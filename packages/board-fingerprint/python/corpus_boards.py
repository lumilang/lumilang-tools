"""Read the reference board corpus: a directory holding boards/<id>.yaml.

The package never reaches into another repository: the caller passes the path (needs PyYAML, dev time only).
@req HW-82
"""
import os


def load_boards(path):
    """The corpus's board entries (path/boards/<id>.yaml), in id order."""
    import yaml
    loader = getattr(yaml, "CSafeLoader", yaml.SafeLoader)
    directory = os.path.join(path, "boards")
    boards = []
    for name in os.listdir(directory):
        if name.endswith(".yaml"):
            with open(os.path.join(directory, name)) as stream:
                boards.append(yaml.load(stream, Loader=loader))
    return sorted(boards, key=lambda board: board["id"])
