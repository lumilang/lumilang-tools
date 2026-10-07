#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.14"
# dependencies = ["pyyaml"]
# ///
"""Generate ha-catalog.json from Home Assistant core's source, read by AST and YAML (HA is never imported)."""
import argparse
import ast
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import urllib.request
from pathlib import Path

import yaml

if sys.version_info < (3, 14):
    sys.exit("HA 2026.9+ uses Python 3.14 syntax; run with: uv run packages/ha-catalog/extract.py")

HERE = Path(__file__).resolve().parent
OUT = HERE / "ha-catalog.json"
SCHEMA = 1

# Entity domains that are not entity platforms (EntityPlatforms) but own entities a panel binds to.
HELPER_DOMAINS = [
    "automation", "counter", "input_boolean", "input_button", "input_datetime", "input_number",
    "input_select", "input_text", "person", "schedule", "script", "sun", "timer", "zone",
]

# Safety policy for the never-auto-bind rule (display-fleet#989). Not in HA's source: our policy, stated here once.
# "always": every entity of the domain; "device_class": only the listed classes; "conditional": some actions only.
SAFETY = {
    "lock": ("always", None, "opens a door (#989)"),
    "alarm_control_panel": ("always", None, "arms and disarms an alarm (#989)"),
    "siren": ("always", None, "sounds a siren (#989)"),
    "valve": ("always", None, "water/gas valves (#989); a valve without a class may be either"),
    "cover": ("device_class", ["door", "garage", "gate"], "physical access: garage, gate, door (#989)"),
    "climate": ("conditional", None, "setpoint extremes (#989)"),
    "water_heater": ("conditional", None, "setpoint extremes (#989)"),
}


def pascal(domain):
    return "".join(p.capitalize() for p in domain.split("_"))


# --------------------------------------------------------------------------- source access

class Source:
    """Files of one HA source tree, from an sdist tarball or a directory."""

    def __init__(self, tar=None, root=None):
        self.files = {}
        if tar:
            with tarfile.open(tar) as tf:
                for m in tf.getmembers():
                    parts = m.name.split("/", 1)
                    if m.isfile() and len(parts) == 2 and self._wanted(parts[1]):
                        self.files[parts[1]] = tf.extractfile(m).read().decode()
        else:
            for p in Path(root).rglob("*"):
                rel = p.relative_to(root).as_posix()
                if p.is_file() and self._wanted(rel):
                    self.files[rel] = p.read_text()

    @staticmethod
    def _wanted(rel):
        return rel in ("homeassistant/const.py", "homeassistant/generated/entity_platforms.py",
                       "homeassistant/generated/device_classes.json", "homeassistant/generated/sensor.json", "homeassistant/strings.json") or bool(
            re.fullmatch(r"homeassistant/components/[a-z0-9_]+/(__init__\.py|const\.py|entity\.py|config_entry\.py|services\.yaml|strings\.json)", rel))

    def get(self, rel):
        return self.files.get(rel)

    def comp(self, domain, name):
        return self.get(f"homeassistant/components/{domain}/{name}")


def fetch_sdist(version):
    meta = json.load(urllib.request.urlopen(f"https://pypi.org/pypi/homeassistant/{version}/json"))
    sdist = next(u for u in meta["urls"] if u["packagetype"] == "sdist")
    cache = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "ha-catalog"
    cache.mkdir(parents=True, exist_ok=True)
    path = cache / sdist["filename"]
    if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != sdist["digests"]["sha256"]:
        print(f"downloading {sdist['url']}", file=sys.stderr)
        data = urllib.request.urlopen(sdist["url"]).read()
        if hashlib.sha256(data).hexdigest() != sdist["digests"]["sha256"]:
            sys.exit("sha256 mismatch against PyPI")
        path.write_bytes(data)
    return path, {"url": sdist["url"], "sha256": sdist["digests"]["sha256"]}


def live_version():
    out = subprocess.check_output(
        ["kubectl", "-n", "home-assistant", "exec", "deploy/home-assistant", "-c", "home-assistant", "--",
         "python3", "-c", "from homeassistant.const import __version__; print(__version__)"], text=True)
    return out.strip().splitlines()[-1]


# --------------------------------------------------------------------------- AST constant resolution

class Consts:
    """Module-level string/int constants and enum classes across const.py files, resolved by name."""

    def __init__(self):
        self.names = {}    # NAME -> value
        self.enums = {}    # Class -> {"base": str, "members": {NAME: value}}
        self.unresolved = []

    def load(self, text, where):
        if not text:
            return None
        tree = ast.parse(text)
        for node in tree.body:
            if isinstance(node, ast.ClassDef):
                bases = [ast.unparse(b) for b in node.bases]
                base = next((b for b in bases if b in ("StrEnum", "IntFlag", "IntEnum", "Enum")), None)
                if base is None and any(b in self.enums for b in bases):
                    base = self.enums[next(b for b in bases if b in self.enums)]["base"]
                if base:
                    self.enums[node.name] = {"base": base, "members": {}, "where": where}
                    for st in node.body:
                        if isinstance(st, ast.Assign) and isinstance(st.targets[0], ast.Name):
                            v = self.value(st.value)
                            if v is None:
                                self.unresolved.append(f"{where}: {node.name}.{st.targets[0].id} = {ast.unparse(st.value)}")
                            self.enums[node.name]["members"][st.targets[0].id] = v
            target = value = None
            if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
                target, value = node.targets[0].id, node.value
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value is not None:
                target, value = node.target.id, node.value
            if target:
                v = self.value(value)
                if v is not None:
                    self.names[target] = v
        return tree

    def value(self, node):
        if isinstance(node, ast.Constant) and isinstance(node.value, (str, int, float)) and not isinstance(node.value, bool):
            return node.value
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            v = self.value(node.operand)
            return -v if isinstance(v, (int, float)) else None
        if isinstance(node, ast.Name):
            return self.names.get(node.id)
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
            e = self.enums.get(node.value.id)
            if e:
                return e["members"].get(node.attr)
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
            a, b = self.value(node.left), self.value(node.right)
            if isinstance(a, int) and isinstance(b, int):
                return a | b
        if isinstance(node, ast.Call) and ast.unparse(node.func) in ("DeprecatedConstant", "DeprecatedConstantEnum") and node.args:
            return self.value(node.args[0])
        return None

    def flag_names(self, node):
        """[CoverEntityFeature.OPEN | CoverEntityFeature.CLOSE] element -> ["CLOSE", "OPEN"]."""
        if isinstance(node, ast.BinOp) and isinstance(node.op, ast.BitOr):
            return sorted(set(self.flag_names(node.left)) | set(self.flag_names(node.right)))
        if isinstance(node, ast.Attribute):
            return [node.attr]
        return [ast.unparse(node)]


# --------------------------------------------------------------------------- per-domain extraction

def strip_none(t):
    parts = [p.strip() for p in t.split("|")]
    parts = [p for p in parts if p != "None"]
    return " | ".join(parts) if parts else "None"


def entity_class(trees, domain):
    classes = [n for t in trees for n in t.body if isinstance(n, ast.ClassDef)]
    names = [f"{pascal(domain)}Entity", f"State{pascal(domain)}Entity", f"Base{pascal(domain)}", pascal(domain)]
    for want in names:
        for c in classes:
            if c.name == want:
                return c
    for c in classes:
        if c.name.endswith("Entity") and not c.name.startswith("_"):
            return c
    for c in classes:  # helpers: class InputButton(collection.CollectionEntity, RestoreEntity)
        if any(ast.unparse(b).endswith("Entity") for b in c.bases):
            return c
    return None


def class_members(cls):
    """Property / _attr_ type annotations of an entity class."""
    props, attrs, state_src = {}, {}, None
    for st in cls.body:
        if isinstance(st, ast.FunctionDef) and st.returns is not None:
            if any(ast.unparse(d) in ("property", "cached_property") for d in st.decorator_list):
                props[st.name] = strip_none(ast.unparse(st.returns))
                if st.name == "state":
                    state_src = ast.unparse(st)
        elif isinstance(st, ast.AnnAssign) and isinstance(st.target, ast.Name) and st.target.id.startswith("_attr_"):
            attrs[st.target.id[6:]] = strip_none(ast.unparse(st.annotation))
    return props, attrs, state_src


def attribute_sources(cls, consts, fn_names=("state_attributes", "capability_attributes")):
    """Attribute name -> (kind, entity property it reads) from the bodies of state_attributes/capability_attributes."""
    found = {}
    for fn in cls.body:
        if not (isinstance(fn, ast.FunctionDef) and fn.name in fn_names):
            continue
        kind = "state" if fn.name == "state_attributes" else "capability"
        local = {}
        for n in ast.walk(fn):
            if isinstance(n, ast.NamedExpr) and isinstance(n.target, ast.Name):
                local[n.target.id] = n.value
            elif isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name):
                local[n.targets[0].id] = n.value

        def prop_of(expr, depth=0):
            if depth > 3:
                return None
            if isinstance(expr, ast.Attribute) and isinstance(expr.value, ast.Name) and expr.value.id == "self":
                return expr.attr
            if isinstance(expr, ast.Name) and expr.id in local:
                return prop_of(local[expr.id], depth + 1)
            if isinstance(expr, ast.Call):  # show_temp(hass, self.current_temperature, ...)
                hits = [a.attr for a in expr.args if isinstance(a, ast.Attribute) and isinstance(a.value, ast.Name)
                        and a.value.id == "self" and a.attr != "hass"]
                return hits[0] if len(hits) == 1 else None
            return None

        pairs = []

        def visit(n, gates):
            if isinstance(n, ast.If):
                g = [a.attr for a in ast.walk(n.test) if isinstance(a, ast.Attribute) and isinstance(a.value, ast.Name)
                     and a.value.id.endswith("EntityFeature")]
                for st in n.body:
                    visit(st, gates + g)
                for st in n.orelse:
                    visit(st, gates)
                return
            if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Subscript):
                pairs.append((n.targets[0].slice, n.value, gates))
            elif isinstance(n, ast.Dict):
                pairs.extend((k, v, gates) for k, v in zip(n.keys, n.values) if k is not None)
            for ch in ast.iter_child_nodes(n):
                visit(ch, gates)

        for st in fn.body:
            visit(st, [])
        for k, v, gates in pairs:
            name = consts.value(k)
            if isinstance(name, str):
                found.setdefault(name, (kind, prop_of(v), sorted(set(gates))))
    return found


def parse_schema(node, consts, module_names, depth=0):
    """voluptuous schema -> {field: {required, type, min, max, options}}; None if not a parseable dict."""
    if depth > 4 or node is None:
        return None
    if isinstance(node, ast.Name) and node.id in module_names:
        return parse_schema(module_names[node.id], consts, module_names, depth + 1)
    if isinstance(node, ast.Call):
        for a in node.args:
            r = parse_schema(a, consts, module_names, depth + 1)
            if r is not None:
                return r
        return None
    if not isinstance(node, ast.Dict):
        return None
    out = {}
    for k, v in zip(node.keys, node.values):
        if k is None:  # **OTHER_SCHEMA
            sub = parse_schema(v, consts, module_names, depth + 1)
            if sub:
                out.update(sub)
            continue
        if not (isinstance(k, ast.Call) and ast.unparse(k.func) in ("vol.Required", "vol.Optional", "vol.Exclusive", "vol.Inclusive")):
            continue
        name = consts.value(k.args[0]) if k.args else None
        if not isinstance(name, str):
            continue
        f = {"required": ast.unparse(k.func) == "vol.Required"}
        f.update(validator_facts(v, consts, module_names))
        out[name] = f
    return out


def validator_facts(node, consts, module_names, depth=0):
    facts = {}
    for n in ast.walk(node):
        if isinstance(n, ast.Name) and n.id in module_names and depth < 3:  # VALID_BRIGHTNESS = vol.All(...)
            for k, v in validator_facts(module_names[n.id], consts, module_names, depth + 1).items():
                facts.setdefault(k, v)
        if isinstance(n, ast.Call):
            fn = ast.unparse(n.func)
            if fn in ("vol.Range", "vol.Clamp"):
                r = {kw.arg: consts.value(kw.value) for kw in n.keywords if kw.arg in ("min", "max")}
                facts.setdefault("_ranges", []).append({k: v for k, v in r.items() if v is not None})
            elif fn == "vol.Coerce" and n.args:
                facts.setdefault("type", ast.unparse(n.args[0]))
            elif fn == "vol.In" and n.args and isinstance(n.args[0], (ast.List, ast.Tuple, ast.Set)):
                vals = [consts.value(e) for e in n.args[0].elts]
                if all(v is not None for v in vals):
                    facts["options"] = vals
            elif fn == "vol.In" and n.args and isinstance(n.args[0], ast.Name) and n.args[0].id in consts.enums:
                facts["options"] = list(consts.enums[n.args[0].id]["members"].values())
            elif fn in ("vol.Coerce",) and n.args and isinstance(n.args[0], ast.Name) and n.args[0].id in consts.enums:
                facts["options"] = list(consts.enums[n.args[0].id]["members"].values())
        elif isinstance(n, ast.Attribute) and isinstance(n.value, ast.Name) and n.value.id == "cv":
            facts.setdefault("type", {"boolean": "bool", "string": "str", "positive_int": "int", "small_float": "float",
                                      "positive_float": "float", "byte": "int", "time_period": "duration",
                                      "datetime": "datetime", "entity_ids": "entity_ids"}.get(n.attr, f"cv.{n.attr}"))
    ranges = facts.pop("_ranges", [])
    if len(ranges) == 1:
        facts.update(ranges[0])
    elif ranges:  # a tuple: one range per element (hs_color: hue, saturation)
        facts["ranges"] = ranges
    if facts.get("type") == "cv.byte":
        facts.update(min=0, max=255)
    return facts


def registered_services(tree, consts, module_names):
    """async_register_entity_service(NAME, schema, method, [required features]) calls."""
    out = {}
    for n in ast.walk(tree):
        if not (isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)
                and n.func.attr in ("async_register_entity_service", "async_register_platform_entity_service")):
            continue
        args = list(n.args)
        kw = {k.arg: k.value for k in n.keywords}
        name_node = args[0] if args else kw.get("name")
        if n.func.attr == "async_register_platform_entity_service":
            args = args[2:] if len(args) > 2 else []  # (hass, domain, name, ...)
            name_node = n.args[2] if len(n.args) > 2 else kw.get("service_name")
        name = consts.value(name_node) if name_node is not None else None
        if not isinstance(name, str):
            continue
        schema_node = args[1] if len(args) > 1 else kw.get("schema")
        feats_node = args[3] if len(args) > 3 else kw.get("required_features")
        entry = {}
        if schema_node is not None and ast.unparse(schema_node) != "None":
            fields = parse_schema(schema_node, consts, module_names)
            entry["fields"] = fields if fields is not None else "unparsed"
        if isinstance(feats_node, (ast.List, ast.Tuple)):
            entry["requires_features"] = [consts.flag_names(e) for e in feats_node.elts]
        out[name] = entry
    return out


def yaml_feature_sets(lst, feature_enum):
    """services.yaml supported_features: [A, [B, C]] -> any of [[A], [B, C]], names stripped of their enum prefix."""
    sets = []
    for e in lst or []:
        items = e if isinstance(e, list) else [e]
        names = []
        for it in items:
            parts = str(it).split(".")
            names.append(parts[-1] if len(parts) == 3 and parts[1] == feature_enum else str(it))
        sets.append(sorted(names))
    return sets


def resolve_key(text, all_strings, depth=0):
    """[%key:component::cover::common::field_speed_name%] -> the string it names in that component's strings.json."""
    def sub(m):
        path = m.group(1).split("::")
        if path[0] not in ("component", "common") or depth > 3:
            return m.group(0)
        node, rest = (all_strings(path[1]), path[2:]) if path[0] == "component" else (all_strings(None), path)
        for p in rest:
            node = node.get(p, {}) if isinstance(node, dict) else {}
        return resolve_key(node, all_strings, depth + 1) if isinstance(node, str) else m.group(0)
    return re.sub(r"\[%key:([a-z0-9_:]+)%\]", sub, text) if isinstance(text, str) else text


def yaml_services(text, domain, feature_enum, strings, all_strings):
    if not text:
        return {}
    data = yaml.safe_load(text) or {}
    tr = (strings or {}).get("services", {})
    out = {}
    for svc, spec in data.items():
        if svc.startswith(".") or not isinstance(spec or {}, dict):  # YAML anchor holders, not services
            continue
        spec = spec or {}
        entry = {}
        t = tr.get(svc, {})
        if t.get("name"):
            entry["name"] = resolve_key(t["name"], all_strings)
        if t.get("description"):
            entry["description"] = resolve_key(t["description"], all_strings)
        target = spec.get("target")
        if target is not None:
            ents = (target or {}).get("entity") or {}
            ents = ents if isinstance(ents, list) else [ents]
            doms = sorted({d for e in ents for d in ([e.get("domain")] if isinstance(e.get("domain"), str) else e.get("domain") or [])})
            entry["target"] = {"domains": doms}
            for e in ents:
                if e.get("supported_features"):
                    entry["target"]["supported_features"] = yaml_feature_sets(e["supported_features"], feature_enum)
                if e.get("device_class"):
                    dc = e["device_class"]
                    entry["target"]["device_class"] = dc if isinstance(dc, list) else [dc]
        fields = {}

        def walk(fs, section=None):
            for fname, f in (fs or {}).items():
                f = f or {}
                if "fields" in f and "selector" not in f:  # a collapsed section
                    walk(f["fields"], fname)
                    continue
                d = {"required": bool(f.get("required", False))}
                ft = t.get("fields", {}).get(fname, {})
                if ft.get("name"):
                    d["name"] = resolve_key(ft["name"], all_strings)
                if ft.get("description"):
                    d["description"] = resolve_key(ft["description"], all_strings)
                if section:
                    d["section"] = section
                if "selector" in f:
                    d["selector"] = f["selector"]
                if "default" in f:
                    d["default"] = f["default"]
                flt = f.get("filter") or {}
                if flt.get("supported_features"):
                    d["supported_features"] = yaml_feature_sets(flt["supported_features"], feature_enum)
                if flt.get("attribute"):
                    d["attribute_filter"] = {k: [str(x).split(".")[-1] if str(x).startswith(domain + ".") else x for x in v]
                                             for k, v in flt["attribute"].items()}
                fields[fname] = d

        walk(spec.get("fields"))
        if fields:
            entry["fields"] = fields
        out[svc] = entry
    return out


def selector_range(sel):
    if not isinstance(sel, dict):
        return {}
    for kind in ("number", "color_temp"):
        if isinstance(sel.get(kind), dict):
            return {k: sel[kind][k] for k in ("min", "max", "step", "unit_of_measurement", "unit") if k in sel[kind]}
    return {}


def unit_map(tree, consts, var):
    """DEVICE_CLASS_UNITS = {XDeviceClass.Y: {UnitOfZ.W, None} | set(UnitOfZ)} -> {y: [units]}."""
    for node in tree.body:
        tgt = node.target if isinstance(node, ast.AnnAssign) else (node.targets[0] if isinstance(node, ast.Assign) else None)
        if not (isinstance(tgt, ast.Name) and tgt.id == var and isinstance(node.value, ast.Dict)):
            continue
        out, bad = {}, []
        for k, v in zip(node.value.keys, node.value.values):
            dc = consts.value(k)
            units = set()
            elts = v.elts if isinstance(v, ast.Set) else []
            if isinstance(v, ast.Call) and ast.unparse(v.func) == "set" and v.args and isinstance(v.args[0], ast.Name):
                e = consts.enums.get(v.args[0].id)
                if e:
                    units |= set(e["members"].values())
                else:
                    bad.append(ast.unparse(v))
            for e in elts:
                if isinstance(e, ast.Starred) and isinstance(e.value, ast.Name) and e.value.id in consts.enums:
                    units |= set(consts.enums[e.value.id]["members"].values())
                elif isinstance(e, ast.Constant) and e.value is None:
                    units.add(None)
                else:
                    uv = consts.value(e)
                    if uv is None:
                        bad.append(ast.unparse(e))
                    else:
                        units.add(uv)
            if not elts and not (isinstance(v, ast.Call)):
                bad.append(ast.unparse(v))
            out[dc] = sorted(units, key=lambda u: (u is not None, u or ""))
        return out, bad
    return None, []


def extract(src, version, origin):
    gaps = []
    base = Consts()
    base.load(src.get("homeassistant/const.py"), "homeassistant/const.py")
    common = {
        "states": ["unavailable", "unknown"],
        "state_attributes": sorted(base.enums["EntityStateAttribute"]["members"].values()),
        "capability_attributes": sorted(base.enums.get("EntityCapabilityAttribute", {"members": {}})["members"].values()),
    }
    platforms = re.findall(r'= "(\w+)"', src.get("homeassistant/generated/entity_platforms.py"))
    gen_dc = json.loads(src.get("homeassistant/generated/device_classes.json") or "{}")
    gen_sensor = json.loads(src.get("homeassistant/generated/sensor.json") or "{}")

    def all_strings(dom):
        return json.loads((src.comp(dom, "strings.json") if dom else src.get("homeassistant/strings.json")) or "{}")

    domains = {}
    for domain in sorted(set(platforms) | set(HELPER_DOMAINS)):
        init = src.comp(domain, "__init__.py")
        if init is None:
            gaps.append(f"{domain}: no __init__.py in the source")
            continue
        c = Consts()
        c.names, c.enums = dict(base.names), {k: dict(v) for k, v in base.enums.items()}
        local_before = set(c.enums)
        c.load(src.comp(domain, "const.py"), f"{domain}/const.py")
        trees = [c.load(src.comp(domain, f), f"{domain}/{f}") for f in ("entity.py", "config_entry.py") if src.comp(domain, f)]
        tree = c.load(init, f"{domain}/__init__.py")
        trees.append(tree)
        # enums the domain defines (not those inherited from homeassistant/const.py)
        own = {k: v for k, v in c.enums.items() if k not in local_before}
        gaps += [f"{domain}: unresolved enum member {u}" for u in c.unresolved]
        strings = json.loads(src.comp(domain, "strings.json") or "{}")
        ec = strings.get("entity_component", {})
        P = pascal(domain)
        d = {"kind": "platform" if domain in platforms else "helper"}

        # device classes
        dc_enum = next((k for k in own if k.endswith("DeviceClass") and own[k]["base"] == "StrEnum"), None)
        dcs = sorted(own[dc_enum]["members"].values()) if dc_enum else []
        if domain in gen_dc and sorted(gen_dc[domain]) != dcs:
            gaps.append(f"{domain}: device classes from AST ({dc_enum}) differ from generated/device_classes.json; the generated list is used")
            dcs = sorted(gen_dc[domain])
        if dcs:
            d["device_class_enum"] = dc_enum
            d["device_classes"] = {dc: ({"name": resolve_key(ec[dc]["name"], all_strings)} if ec.get(dc, {}).get("name") else {}) for dc in dcs}

        # features
        feat_enum = next((k for k in own if own[k]["base"] == "IntFlag" and k.endswith("Feature")), None)
        if feat_enum:
            d["features"] = {"enum": feat_enum, "flags": dict(sorted(own[feat_enum]["members"].items(), key=lambda kv: kv[1] or 0))}

        # states
        cls = entity_class(trees, domain)
        props, attr_types, state_src = class_members(cls) if cls else ({}, {}, None)
        state_enum = next((k for k in (f"{P}State", f"{P}Activity", "HVACMode") if k in own), None)
        translated = sorted(ec.get("_", {}).get("state", {}).keys())
        if state_enum:
            vals = sorted(own[state_enum]["members"].values())
            d["states"] = {"values": vals, "source": state_enum}
            extra = sorted(set(translated) - set(vals))
            if extra:
                gaps.append(f"{domain}: strings.json translates states not in {state_enum}: {extra}")
        elif state_src and "isoformat" in state_src:
            d["states"] = {"kind": "timestamp", "source": f"{cls.name}.state"}
        elif translated and domain not in ("sensor",):
            d["states"] = {"values": translated, "source": "strings.json"}
        else:
            d["states"] = {"kind": "free", "source": None}
            if domain not in ("sensor", "number", "text", "select", "date", "time", "datetime", "input_number",
                              "input_text", "input_select", "input_datetime", "counter"):
                gaps.append(f"{domain}: no state values found (no State enum, no isoformat state, no strings.json states)")
        if cls:
            d["entity_class"] = cls.name

        # attributes
        attrs = {}
        for enum_name, kind in [(k, "capability" if "Capability" in k else "state") for k in own
                                if k.endswith(("StateAttribute", "CapabilityAttribute"))]:
            for v in own[enum_name]["members"].values():
                attrs.setdefault(v, {"kind": kind, "source": enum_name})
        if cls:
            for name, (kind, prop, gates) in attribute_sources(cls, c).items():
                a = attrs.setdefault(name, {"kind": kind, "source": f"{cls.name}.{kind}_attributes"})
                if prop:
                    a["property"] = prop
                if gates:
                    a["when_features"] = gates
        for name in ec.get("_", {}).get("state_attributes", {}):
            attrs.setdefault(name, {"kind": "state", "source": "strings.json"})
        untyped = []
        for name, a in attrs.items():
            prop = a.get("property") or name
            t = props.get(prop) or attr_types.get(prop)
            if t:
                a["type"] = t
            else:
                untyped.append(name)
        if untyped:
            gaps.append(f"{domain}: attribute types not found on the entity class: {', '.join(sorted(untyped))}")
        d["attributes"] = dict(sorted(attrs.items()))

        # services: services.yaml is the UI contract; the Python registration is what HA enforces
        module_names = {}
        for node in (n for t in trees for n in t.body):
            if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Name):
                module_names[node.targets[0].id] = node.value
            elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.value is not None:
                module_names[node.target.id] = node.value
        svc = yaml_services(src.comp(domain, "services.yaml"), domain, feat_enum, strings,
                            all_strings)
        reg = {}
        for t in trees:
            reg.update(registered_services(t, c, module_names))
        for name, r in reg.items():
            s = svc.setdefault(name, {})
            if "requires_features" in r:
                s["requires_features"] = r["requires_features"]
            if isinstance(r.get("fields"), dict):
                for fname, facts in r["fields"].items():
                    f = s.setdefault("fields", {}).setdefault(fname, {"required": facts["required"]})
                    f["schema"] = {k: v for k, v in facts.items() if k != "required"}
                    if facts["required"] != f["required"]:
                        gaps.append(f"{domain}.{name}.{fname}: required in schema={facts['required']}, in services.yaml={f['required']}")
            elif r.get("fields") == "unparsed":
                gaps.append(f"{domain}.{name}: service schema not parsed from AST (fields come from services.yaml only)")
        if svc:
            d["services"] = dict(sorted(svc.items()))
        flags = set(d.get("features", {}).get("flags", {}))
        for sname, sv in d.get("services", {}).items():
            sets = sv.get("requires_features", []) + sv.get("target", {}).get("supported_features", []) + [
                fs for f in sv.get("fields", {}).values() for fs in f.get("supported_features", [])]
            bad = sorted({n for fs in sets for n in fs if n not in flags})
            if bad:
                gaps.append(f"{domain}.{sname}: feature names not in {feat_enum}: {bad}")

        # attribute ranges: a service field of the same name, or the name without current_/target_
        # (scalars only; "schema" = vol.Range HA enforces, "selector" = the UI's slider bounds)
        svc_order = sorted(d.get("services", {}).items(), key=lambda kv: (not kv[0].startswith(("set_", "turn_on")), kv[0]))
        for name, a in d["attributes"].items():
            if not re.fullmatch(r"int|float|int \| float|float \| int", a.get("type", "")):
                continue
            # a measured current_X borrows X's bounds only where HA enforces them (cover position 0-100)
            for cand, need_schema in ((name, False), (re.sub(r"^current_", "", name), True)):
                hit = next(((s, f) for s, sv in svc_order for fn, f in sv.get("fields", {}).items()
                            if fn == cand and ("min" in f.get("schema", {}) or
                                               (not need_schema and selector_range(f.get("selector"))))), None)
                if hit:
                    s, f = hit
                    sch = {k: v for k, v in f.get("schema", {}).items() if k in ("min", "max")}
                    rng = sch or selector_range(f.get("selector"))
                    a.update({k: v for k, v in rng.items() if k in ("min", "max", "unit", "unit_of_measurement")})
                    a["range_from"] = {"field": f"{domain}.{s}.{cand}", "by": "schema" if sch else "selector"}
                    break

        # other enums the domain defines (modes, actions, colour modes)
        rest = {k: sorted(v["members"].values(), key=str) for k, v in own.items()
                if k not in (dc_enum, feat_enum, state_enum) and not k.endswith(("StateAttribute", "CapabilityAttribute"))
                and v["base"] == "StrEnum"}
        if rest:
            d["enums"] = rest

        # units per device class (sensor, number) and state classes
        const_tree = ast.parse(src.comp(domain, "const.py") or "")
        if domain in ("sensor", "number"):
            units, bad = unit_map(const_tree, c, "DEVICE_CLASS_UNITS")
            gaps += [f"{domain}: unit not resolved: {b}" for b in bad]
            for dc, u in (units or {}).items():
                if dc in d.get("device_classes", {}):
                    d["device_classes"][dc]["units"] = u
            if domain == "sensor":
                numeric = set(gen_sensor.get("numeric_device_classes", []))
                for dc, v in d["device_classes"].items():
                    v["numeric"] = dc in numeric
                    g = gen_sensor.get("device_class_units", {}).get(dc)
                    if g is not None and sorted(g, key=lambda u: (u is not None, u or "")) != v.get("units"):
                        gaps.append(f"sensor.{dc}: units from AST differ from generated/sensor.json")
                sc_enum = own.get("SensorStateClass")
                d["state_classes"] = sorted(sc_enum["members"].values()) if sc_enum else gen_sensor.get("state_classes", [])
                for node in const_tree.body:
                    tgt = node.target if isinstance(node, ast.AnnAssign) else None
                    if isinstance(tgt, ast.Name) and tgt.id == "DEVICE_CLASS_STATE_CLASSES" and isinstance(node.value, ast.Dict):
                        for k, v in zip(node.value.keys, node.value.values):
                            dc = c.value(k)
                            if dc in d["device_classes"] and isinstance(v, ast.Set):
                                d["device_classes"][dc]["state_classes"] = sorted(c.value(e) for e in v.elts)
                            elif dc in d["device_classes"]:
                                d["device_classes"][dc]["state_classes"] = []

        # safety
        level, classes, reason = SAFETY.get(domain, ("none", None, None))
        d["safety"] = {"level": level, "decided_by": "extract.py SAFETY policy"}
        if reason:
            d["safety"]["reason"] = reason
        for dc, v in d.get("device_classes", {}).items():
            v["safety"] = level == "always" or (level == "device_class" and dc in classes)
        if True:
            for dc in classes or []:
                if dc not in d.get("device_classes", {}):
                    gaps.append(f"{domain}: safety class {dc} is not an HA device class")
        domains[domain] = d

    return {
        "schema": SCHEMA,
        "ha_version": version,
        "source": origin,
        "common": common,
        "domains": domains,
        "gaps": sorted(set(gaps)),
    }


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--version", default=None, help="HA version (e.g. 2026.9.3), or 'live' for the cluster's; default: the version in ha-catalog.json")
    ap.add_argument("--src", help="an unpacked HA source tree or sdist tarball instead of downloading from PyPI")
    ap.add_argument("--out", default=str(OUT))
    a = ap.parse_args()
    version = a.version
    if version == "live":
        version = live_version()
    if version is None:
        version = json.loads(OUT.read_text())["ha_version"]
    if a.src and os.path.isdir(a.src):
        src, origin = Source(root=a.src), {"path": "local tree"}
    elif a.src:
        src, origin = Source(tar=a.src), {"sha256": hashlib.sha256(Path(a.src).read_bytes()).hexdigest()}
    else:
        path, origin = fetch_sdist(version)
        src = Source(tar=path)
    cat = extract(src, version, origin)
    Path(a.out).write_text(json.dumps(cat, indent=1, sort_keys=True, ensure_ascii=False) + "\n")
    print(f"{a.out}: HA {version}, {len(cat['domains'])} domains, "
          f"{sum(len(d.get('device_classes', {})) for d in cat['domains'].values())} device classes, {len(cat['gaps'])} gaps",
          file=sys.stderr)


if __name__ == "__main__":
    main()
