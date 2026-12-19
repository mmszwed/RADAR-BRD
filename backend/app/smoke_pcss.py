"""One fixed synthetic note. Independently exercises the configured PCSS adapter."""

import os
import sys

import httpx

from app.core import ENDPOINT, MODEL
from app.medical import ProviderError, run_extraction


def main():
    if (
        not os.getenv("PCSS_API_KEY")
        or os.getenv("PCSS_API_URL", ENDPOINT) != ENDPOINT
        or os.getenv("PCSS_MODEL", MODEL) != MODEL
    ):
        print("PCSS_CONFIG_MISSING")
        return 2
    notes = [
        {
            "source_ref": "DEMO-N1",
            "source_type": "clinical_note",
            "note_at": None,
            "text": "Upadek z roweru. Miejsce zdarzenia nieustalone.",
        }
    ]
    try:
        with httpx.Client(timeout=httpx.Timeout(90, connect=10)) as client:
            result, errors = run_extraction(client, "pcss", "DEMO", notes)
    except ProviderError as err:
        print(err.code)
        return 1
    print(
        "PCSS_RESPONSE", "validation=" + (",".join(errors) or "ok"), "vehicle=" + result["vehicle"]["value"]
    )
    return int(bool(errors) or result["vehicle"]["value"] != "bicycle")


if __name__ == "__main__":
    sys.exit(main())
