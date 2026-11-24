// Builds a clean, professional campaign brief PDF entirely in the browser.
// jsPDF is loaded lazily so it doesn't bloat the main bundle — it is only
// downloaded the first time someone exports a PDF.
//
// Layout (A4, portrait):
//   dark header band (brand + date) → title → meta box → thumbnail image
//   (when one was generated) → numbered sections (hooks, caption, content
//   angles, CTA, thumbnail headline) → footer on every page.
// Text is always wrapped with splitTextToSize before drawing, so nothing
// overflows, and each section starts on a fresh page when it would not
// fit with its heading plus a few lines of content.
// All campaign text is sanitized first: jsPDF's built-in fonts only cover
// Latin characters, so Devanagari, emoji and other non-Latin text is
// stripped (it would otherwise render as garbage). Long paragraphs flow
// across pages with at least two lines kept together at every break, so
// a single line never strands alone at the top of a page and no page is
// left half empty; short list items stay whole.

const INK = [22, 21, 15];
const INK_SOFT = [87, 84, 74];
const INK_FAINT = [138, 134, 122];
const ACCENT = [255, 77, 0];
const PAPER = [247, 244, 237];
const META_BG = [239, 234, 221];
const RULE = [220, 215, 200];

// Characters jsPDF's built-in fonts can render: printable ASCII, newlines,
// Latin-1, and the common punctuation jsPDF maps to WinAnsi (smart quotes,
// dashes, bullet, ellipsis, euro). Everything else — Devanagari, emoji,
// other scripts — would render as garbage, so it is stripped.
const UNSUPPORTED_CHARS = /[^\x20-\x7E\n\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g;

function cleanText(text) {
  return String(text ?? '')
    .replace(/[\t\r]+/g, ' ')
    .replace(UNSUPPORTED_CHARS, '')
    .replace(/[ \u00A0]+/g, ' ')
    .replace(/[ \u00A0]+\n/g, '\n')
    .replace(/\n[ \u00A0]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// The generated thumbnail arrives as a WebP data URL. jsPDF's WebP
// support varies, so convert it to JPEG on a canvas first. Returns null
// on any failure — the PDF simply skips the image in that case.
async function toJpegDataUrl(dataUrl) {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image')) {
    return null;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxWidth = 1200;
        const scale = Math.min(1, maxWidth / img.naturalWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#16150f';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve({
          dataUrl: canvas.toDataURL('image/jpeg', 0.85),
          width: canvas.width,
          height: canvas.height
        });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function exportCampaignPdf(input, options = {}) {
  const { jsPDF } = await import('jspdf');
  // Sanitize once, up front — every section below writes from this copy,
  // so no non-Latin character can reach the PDF.
  const campaign = {
    ...input,
    title: cleanText(input.title),
    topic: cleanText(input.topic),
    platform: cleanText(input.platform),
    audience: cleanText(input.audience),
    goal: cleanText(input.goal),
    tone: cleanText(input.tone),
    hooks: (input.hooks || []).map(cleanText).filter(Boolean),
    caption: cleanText(input.caption),
    ideas: (input.ideas || []).map(cleanText).filter(Boolean),
    cta: cleanText(input.cta),
    thumbnail: cleanText(input.thumbnail),
  };
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 48;
  const contentWidth = pageWidth - margin * 2;
  const bottomLimit = pageHeight - margin;
  let y = 0;

  const newPage = () => {
    doc.addPage();
    y = margin;
  };

  const ensureSpace = (needed) => {
    if (y + needed > bottomLimit) newPage();
  };

  const rule = () => {
    ensureSpace(14);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(1);
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;
  };

  // Writes a block of lines with widow/orphan control: a long block flows
  // across pages, never breaking so that a single line is left alone at
  // the top of a page — at least two lines always travel together across
  // a break. Short blocks (list items) pass keepTogether to stay whole
  // when they fit on a fresh page; paragraphs always flow, so a long
  // caption fills the page instead of jumping to the next one and
  // leaving the rest blank.
  const writeLines = (lines, drawLine, lineHeight, keepTogether = false) => {
    const blockHeight = lines.length * lineHeight;
    if (
      keepTogether &&
      lines.length > 1 &&
      blockHeight <= bottomLimit - margin &&
      y + blockHeight > bottomLimit
    ) {
      newPage();
    }
    let i = 0;
    while (i < lines.length) {
      const remaining = lines.length - i;
      const fitsHere = Math.max(0, Math.floor((bottomLimit - y) / lineHeight));
      if (remaining <= fitsHere) {
        for (; i < lines.length; i++) {
          drawLine(lines[i], i);
          y += lineHeight;
        }
        break;
      }
      if (fitsHere <= 1) {
        newPage();
        continue;
      }
      let take = fitsHere;
      if (remaining - take === 1) take -= 1;
      for (let k = 0; k < take; k++, i++) {
        drawLine(lines[i], i);
        y += lineHeight;
      }
      newPage();
    }
  };

  // Section heading: numbered eyebrow + title, kept with the content
  // that follows (never left alone at the bottom of a page).
  const sectionHeading = (number, title) => {
    // Heading (20pt) plus two lines of content at the largest line
    // height used (20pt), so the heading never sits alone at the
    // bottom while its content moves to the next page.
    ensureSpace(64);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(...ACCENT);
    doc.text(`${number}  ·  ${title.toUpperCase()}`, margin, y);
    y += 20;
  };

  const paragraph = (text, { size = 11, color = [45, 43, 36], lineHeight = 16, bold = false } = {}) => {
    if (!text) return;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...color);
    const lines = doc.splitTextToSize(String(text), contentWidth);
    writeLines(lines, (line) => doc.text(line, margin, y), lineHeight);
    y += 6;
  };

  const numberedList = (items) => {
    (items || []).forEach((item, index) => {
      const lines = doc.splitTextToSize(String(item), contentWidth - 28);
      writeLines(lines, (line, lineIndex) => {
        if (lineIndex === 0) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(...ACCENT);
          doc.text(`${index + 1}.`, margin, y);
        }
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(45, 43, 36);
        doc.text(line, margin + 28, y);
      }, 16, true);
      y += 5;
    });
    y += 4;
  };

  const bulletList = (items) => {
    (items || []).forEach((item) => {
      const lines = doc.splitTextToSize(String(item), contentWidth - 20);
      writeLines(lines, (line, lineIndex) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(45, 43, 36);
        if (lineIndex === 0) doc.text('•', margin, y);
        doc.text(line, margin + 20, y);
      }, 16, true);
      y += 5;
    });
    y += 4;
  };

  // ---- Header band (first page only) ----
  doc.setFillColor(...INK);
  doc.rect(0, 0, pageWidth, 84, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...PAPER);
  doc.text('CREATOROS AI', margin, 36);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(200, 196, 184);
  doc.text('CAMPAIGN BRIEF', margin, 54);
  const dateLabel = campaign.created_at
    ? new Date(campaign.created_at).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      })
    : new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
  doc.setFontSize(9);
  doc.text(dateLabel, pageWidth - margin, 36, { align: 'right' });

  // ---- Title ----
  y = 118;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(24);
  doc.setTextColor(...INK);
  const titleLines = doc.splitTextToSize(campaign.title || 'Untitled campaign', contentWidth);
  titleLines.slice(0, 3).forEach((line) => {
    ensureSpace(30);
    doc.text(line, margin, y);
    y += 30;
  });
  y += 6;

  // ---- Meta box ----
  const metaRows = [
    ['Topic', campaign.topic],
    ['Platform', campaign.platform],
    ['Audience', campaign.audience],
    ['Goal', campaign.goal],
    ['Tone', campaign.tone]
  ].filter(([, value]) => value);
  if (metaRows.length > 0) {
    // Measure first so the box is exactly as tall as its rows.
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const rowLines = metaRows.map(([, value]) =>
      doc.splitTextToSize(String(value), contentWidth - 130)
    );
    const boxHeight = rowLines.reduce((sum, lines) => sum + lines.length * 16, 0) + 26;
    ensureSpace(boxHeight + 16);
    const boxTop = y;
    doc.setFillColor(...META_BG);
    doc.roundedRect(margin, boxTop, contentWidth, boxHeight, 8, 8, 'F');
    let rowY = boxTop + 20;
    metaRows.forEach(([labelText, value], index) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...INK_SOFT);
      doc.text(labelText, margin + 14, rowY);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...INK);
      rowLines[index].forEach((line) => {
        doc.text(line, margin + 110, rowY);
        rowY += 16;
      });
    });
    y = boxTop + boxHeight + 18;
  }

  // ---- Thumbnail image (only when one was generated) ----
  const image = await toJpegDataUrl(options.thumbnailImage);
  if (image) {
    const maxImageHeight = 250;
    const aspect = image.width / image.height;
    let imageWidth = contentWidth;
    let imageHeight = imageWidth / aspect;
    if (imageHeight > maxImageHeight) {
      imageHeight = maxImageHeight;
      imageWidth = imageHeight * aspect;
    }
    ensureSpace(imageHeight + 54);
    sectionHeading('00', 'Thumbnail');
    try {
      doc.addImage(
        image.dataUrl,
        'JPEG',
        margin + (contentWidth - imageWidth) / 2,
        y,
        imageWidth,
        imageHeight
      );
      y += imageHeight + 8;
    } catch {
      // Image could not be embedded — the headline section below
      // still carries the thumbnail text.
    }
    if (campaign.thumbnail) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(...INK);
      const captionLines = doc.splitTextToSize(campaign.thumbnail.toUpperCase(), contentWidth);
      captionLines.forEach((line) => {
        ensureSpace(17);
        doc.text(line, margin, y);
        y += 17;
      });
      y += 4;
    }
    rule();
  }

  // ---- Content sections ----
  if ((campaign.hooks || []).length > 0) {
    sectionHeading('01', 'Hooks');
    numberedList(campaign.hooks);
    rule();
  }

  if (campaign.caption) {
    sectionHeading('02', 'Caption');
    paragraph(campaign.caption);
    rule();
  }

  if ((campaign.ideas || []).length > 0) {
    sectionHeading('03', 'Content angles');
    bulletList(campaign.ideas);
    rule();
  }

  if (campaign.cta) {
    sectionHeading('04', 'Call to action');
    paragraph(campaign.cta, { bold: true, color: INK });
    rule();
  }

  if (campaign.thumbnail) {
    sectionHeading('05', 'Thumbnail headline');
    paragraph(campaign.thumbnail.toUpperCase(), { size: 14, bold: true, lineHeight: 20, color: INK });
  }

  // ---- Footer on every page ----
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(...RULE);
    doc.setLineWidth(1);
    doc.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...INK_FAINT);
    doc.text('Created with CreatorOS AI', margin, pageHeight - 22);
    doc.text(`Page ${page} of ${pages}`, pageWidth - margin, pageHeight - 22, { align: 'right' });
  }

  const safeTitle = (campaign.title || 'campaign')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  doc.save(`creatoros-${safeTitle || 'campaign'}-brief.pdf`);
}
