import { NextRequest } from "next/server";
import {
  generateValidDocx,
  generateValidPdf,
  type PrintableDoc,
} from "../../../../lib/docGen";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { format?: "pdf" | "docx"; doc?: PrintableDoc };
    const format = body.format === "docx" ? "docx" : "pdf";
    const doc = body.doc;
    if (!doc || !doc.subject) {
      return Response.json({ error: "Missing document payload" }, { status: 400 });
    }
    const bytes = format === "pdf" ? generateValidPdf(doc) : generateValidDocx(doc);
    const filename = `${(doc.number || "RADAR-IMPACT-2026").replace(/[\\/:*?"<>|\s]+/g, "-")}.${format}`;

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type":
          format === "pdf"
            ? "application/pdf"
            : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(bytes.length),
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json({ error: "Export failed" }, { status: 500 });
  }
}
