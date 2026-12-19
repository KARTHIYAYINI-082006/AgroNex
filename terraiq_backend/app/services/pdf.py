"""Invoice PDF (English layout — Devanagari shaping in reportlab is unreliable; see README Assumptions)."""
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.models import Farmer, Invoice, InvoiceItem, Payment, Village

GREEN = colors.HexColor("#2f5d34")


def rs(v) -> str:
    """Indian digit grouping, e.g. 1,23,456.00 (reportlab's base fonts have no ₹ glyph, so 'Rs')."""
    s = f"{float(v):.2f}"
    whole, frac = s.split(".")
    neg = whole.startswith("-")
    whole = whole.lstrip("-")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        whole = ",".join(parts + [tail])
    return f"{'-' if neg else ''}Rs {whole}.{frac}"


def invoice_pdf(inv: Invoice, items: list[InvoiceItem], payments: list[Payment], farmer: Farmer, village: Village,
                business: dict) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=15 * mm, rightMargin=15 * mm, topMargin=15 * mm, bottomMargin=15 * mm,
                            title=f"Bill {inv.number}")
    ss = getSampleStyleSheet()
    small = ss["Normal"].clone("small", fontSize=9, leading=12)
    h = ss["Title"].clone("h", textColor=GREEN, alignment=0, fontSize=18)
    story = [
        Paragraph(business.get("business_name") or "Dharti Agri Rentals", h),
        Paragraph(f"{business.get('business_address') or ''} &nbsp; {business.get('business_phone') or ''}", small),
        Spacer(1, 6 * mm),
    ]
    meta = Table([
        ["Bill no.", inv.number, "Farmer", farmer.name],
        ["Date", inv.issue_date.strftime("%d %b %Y"), "Phone", farmer.phone or "-"],
        ["Status", inv.status.upper(), "Village", village.name_en if village else "-"],
    ], colWidths=[22 * mm, 55 * mm, 22 * mm, 81 * mm])
    meta.setStyle(TableStyle([("FONTSIZE", (0, 0), (-1, -1), 9), ("TEXTCOLOR", (0, 0), (0, -1), colors.grey),
                              ("TEXTCOLOR", (2, 0), (2, -1), colors.grey), ("FONTNAME", (1, 0), (1, 0), "Helvetica-Bold")]))
    story += [meta, Spacer(1, 6 * mm)]
    head = ["Date", "Field", "Service / item", "Qty", "Rate", "Disc.", "Amount"]
    rows = [head]
    for it in items:
        qty = f"{float(it.qty):g} {it.unit}{'s' if float(it.qty) != 1 else ''}"
        if it.stuck_minutes:
            qty += f"\n(stuck {it.stuck_minutes} min)"
        disc = f"{float(it.discount_pct):g}%\n-{rs(it.discount_amount)}" if it.discount_amount else "-"
        rows.append([it.service_date.strftime("%d-%m-%y"), it.field_name or "-", Paragraph(it.description, small), qty,
                     rs(it.rate), disc, rs(it.amount)])
    t = Table(rows, colWidths=[18 * mm, 26 * mm, 50 * mm, 24 * mm, 22 * mm, 20 * mm, 24 * mm], repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), GREEN), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
        ("FONTSIZE", (0, 0), (-1, -1), 8.5), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ALIGN", (3, 1), (-1, -1), "RIGHT"), ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#e0dacb")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f6f4ee")]),
    ]))
    story += [t, Spacer(1, 4 * mm)]
    paid = sum(float(p.amount) for p in payments)
    totals = [["Subtotal", rs(inv.subtotal)], ["Group discount", f"-{rs(inv.discount_total)}"],
              ["GST (0%) — Agricultural machinery hire – GST exempt", rs(inv.gst_amount)], ["Total", rs(inv.total)],
              ["Paid", rs(paid)], ["Balance due", rs(float(inv.total) - paid)]]
    tt = Table(totals, colWidths=[140 * mm, 44 * mm])
    tt.setStyle(TableStyle([("ALIGN", (1, 0), (1, -1), "RIGHT"), ("ALIGN", (0, 0), (0, -1), "RIGHT"),
                            ("FONTSIZE", (0, 0), (-1, -1), 9), ("FONTNAME", (0, 3), (-1, 3), "Helvetica-Bold"),
                            ("FONTNAME", (0, 5), (-1, 5), "Helvetica-Bold"), ("TEXTCOLOR", (0, 5), (-1, 5), GREEN),
                            ("LINEABOVE", (0, 3), (-1, 3), 0.5, colors.grey)]))
    story.append(tt)
    if payments:
        story += [Spacer(1, 5 * mm), Paragraph("<b>Payments received</b>", small)]
        story.append(Table([[p.paid_at.strftime("%d-%m-%Y"), p.method.upper(), p.reference or "-", rs(p.amount)] for p in payments],
                           colWidths=[30 * mm, 20 * mm, 90 * mm, 44 * mm],
                           style=[("FONTSIZE", (0, 0), (-1, -1), 8.5), ("ALIGN", (3, 0), (3, -1), "RIGHT")]))
    story += [Spacer(1, 8 * mm), Paragraph(
        "Machine hire for farming carries no GST. Every line follows the hour-meter / area recorded in the field and "
        "confirmed by the farmer. Thank you.", small)]
    doc.build(story)
    return buf.getvalue()
