import { PDFParse } from "pdf-parse";

export async function extractPDFText(pdfBuffer) {
  const parser = new PDFParse({ data: pdfBuffer });
  try {
    const result = await parser.getText();
    return result?.text || "";
  } finally {
    await parser.destroy();
  }
}

export default extractPDFText;
