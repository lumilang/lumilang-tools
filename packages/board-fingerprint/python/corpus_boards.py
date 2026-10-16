"""Read the reference board corpus: a directory (corpus.yaml and boards/<id>.yaml) or the older single YAML file.

The package never reaches into another repository: the caller passes the path (needs PyYAML, dev time only).
@req HW-82
"""
import os


def load_boards(path):
    """The corpus's board entries, in id order."""
    import yaml
    if not os.path.isdir(path):
        return yaml.safe_load(open(path))["boards"]
    directory = os.path.join(path, "boards")
    boards = [yaml.safe_load(open(os.path.join(directory, name))) for name in os.listdir(directory) if name.endswith(".yaml")]
    return sorted(boards, key=lambda board: board["id"])
