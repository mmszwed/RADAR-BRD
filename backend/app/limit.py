"""Bound the request before multipart parsing, including chunked transfers."""

from uuid import uuid4

from starlette.responses import JSONResponse


class BodyLimit:
    def __init__(self, app, limit=5_200_000):
        self.app, self.limit = app, limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in ("POST", "PATCH"):
            return await self.app(scope, receive, send)

        async def oversized():
            response = JSONResponse(
                {
                    "error": {
                        "code": "FILE_TOO_LARGE",
                        "message": "Przekroczono limit rozmiaru żądania.",
                        "request_id": str(uuid4()),
                    }
                },
                413,
            )
            await response(scope, receive, send)

        length = dict(scope["headers"]).get(b"content-length", b"")
        if length.isdigit() and int(length) > self.limit:
            return await oversized()
        # Bounded collection prevents the multipart spooler consuming an unbounded upload.
        buf = bytearray()
        while True:
            msg = await receive()
            if msg["type"] == "http.disconnect":
                return
            buf.extend(msg.get("body", b""))
            if len(buf) > self.limit:
                return await oversized()
            if not msg.get("more_body"):
                break
        consumed = False

        async def bounded():
            nonlocal consumed
            if consumed:
                return await receive()
            consumed = True
            return {"type": "http.request", "body": bytes(buf), "more_body": False}

        await self.app(scope, bounded, send)
