#!/usr/bin/env python3
"""Offline atomic-cycle simulator CLI (Python). Same options as src/py/cycle_simulator.py.

    python3 examples/py/cycle_simulator.py --buys 3 --size 50 --cycles 10
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src", "py"))
from cycle_simulator import main  # noqa: E402

if __name__ == "__main__":
    sys.exit(main())
