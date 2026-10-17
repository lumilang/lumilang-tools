"""Read display-fleet's board data bundle (boards/board-data.json, format board-data v1), the one source the ranker maps and the catalogue are built from.

The package never reaches into another repository: the caller passes the bundle's path. What a board file states and the bundle does not carry yet
(the `probe` mark, `sku`, the stated diagonal and shape, the display data lines) is read from the file its `layers` name, beside the bundle (needs PyYAML, dev time only).
@req HW-146
"""

import json
import os
import re


def normal(identifier):
    """The spelling-blind form of an id, as tools/boardview.py writes it: lower case, '-' and '.' as '_', no `corpus:` prefix."""
    return re.sub(r"[-.]", "_", str(identifier).split(":", 1)[-1].lower())


def load_yaml(path):
    import yaml  # dev-time only: the runtime twin is pure stdlib
    with open(path) as handle:
        return yaml.safe_load(handle) or {}


class Bundle:
    def __init__(self, path):
        self.directory = os.path.dirname(os.path.abspath(path))
        with open(path) as handle:
            document = json.load(handle)
        if document.get("format") != "board-data" or document.get("v") != 1:
            raise SystemExit(f"{path} is not a board-data v1 bundle")
        self.records = document["boards"]
        self.by_name = {normal(name): record for record in self.records for name in [record["id"], *record["aliases"]]}

    def find(self, identifier):
        return self.by_name.get(normal(identifier))

    @staticmethod
    def fact(record, name):
        """A fact's value; None while it is unknown, so a view never reads unknown as none. A fact a source says is none keeps its 0, [] or {}."""
        fact = record["facts"][name]
        return None if fact["state"] == "unknown" else fact["value"]

    @staticmethod
    def unverified(record, name):
        return record["facts"][name].get("unverified") is not False

    def curated_document(self, record):
        name = record["layers"]["curated"]
        return load_yaml(os.path.join(self.directory, os.path.basename(name))) if name else {}

    def reference_document(self, row_id):
        return load_yaml(os.path.join(self.directory, "reference", "boards", f"{row_id}.yaml"))

    def display_data(self, record):
        """The display's data lines, D0 first: the bundle's `display_pins.data` once it carries them, else the file or reference row the display pins come from."""
        pins = self.fact(record, "display_pins") or {}
        if isinstance(pins.get("data"), list):
            return pins["data"]
        if record["facts"]["display_pins"]["state"] == "unknown":
            return []
        if record["facts"]["display_pins"]["layer"] == "curated":
            stated = ((self.curated_document(record).get("panel") or {}).get("pins") or {}).get("data")
        else:
            rows = sorted(record["layers"]["reference"], key=lambda row: normal(row) != normal(record["id"]))
            stated = next((data for data in (((self.reference_document(row).get("pins") or {}).get("data")) for row in rows) if isinstance(data, list)), None)
        return stated if isinstance(stated, list) else []
