import { useCallback, useEffect, useRef, useState } from 'react';
import { generateThumbnail } from '../lib/api.js';

const ASPECTS = {
  YouTube: { label: 'YouTube · 16:9', width: 1280, height: 720 },
  Instagram: { label: 'Instagram · 4:5', width: 1080, height: 1350 },
  TikTok: { label: 'TikTok · 9:16', width: 1080, height: 1920 },
  LinkedIn: { label: 'LinkedIn · 1200×627', width: 1280, height: 668 },
  X: { label: 'X · 16:9', width: 1280, height: 720 }
};

const COLORS = [
  { name: 'White', value: '#FFFFFF' },
  { name: 'Ink', value: '#16150F' },
  { name: 'Tangerine', value: '#FF4D00' },
  { name: 'Lime', value: '#D8FF3D' },
  { name: 'Sky', value: '#7DD3FC' }
];

function wrapText(ctx, text, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export default function ThumbnailEditor({ campaign, initialImage, onImageChange, onClose }) {
  const canvasRef = useRef(null);
  const imageRef = useRef(null);
  const [image, setImage] = useState(initialImage || null);
  const [headline, setHeadline] = useState(campaign?.thumbnail || '');
  const [fontSize, setFontSize] = useState(96);
  const [placement, setPlacement] = useState('bottom');
  const [color, setColor] = useState('#FFFFFF');
  const [style, setStyle] = useState('shadow');
  const [scrim, setScrim] = useState(true);
  const [aspectKey, setAspectKey] = useState(
    ASPECTS[campaign?.platform] ? campaign.platform : 'YouTube'
  );
  const [editPrompt, setEditPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const aspect = ASPECTS[aspectKey];

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { width, height } = aspect;
    canvas.width = width;
    canvas.height = height;

    // Background
    ctx.fillStyle = '#16150F';
    ctx.fillRect(0, 0, width, height);

    // Image, cover-fit
    const img = imageRef.current;
    if (img && img.complete && img.naturalWidth) {
      const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
      const drawWidth = img.naturalWidth * scale;
      const drawHeight = img.naturalHeight * scale;
      ctx.drawImage(img, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    }

    // Headline
    const text = headline.trim();
    if (!text) return;
    const padding = Math.round(width * 0.06);
    const maxWidth = width - padding * 2;
    const font = `800 ${fontSize}px "Bricolage Grotesque", "Inter", sans-serif`;
    ctx.font = font;
    ctx.textBaseline = 'top';
    const lines = wrapText(ctx, text.toUpperCase(), maxWidth);
    const lineHeight = Math.round(fontSize * 1.05);
    const blockHeight = lines.length * lineHeight;

    let startY;
    if (placement === 'top') startY = padding;
    else if (placement === 'center') startY = (height - blockHeight) / 2;
    else startY = height - blockHeight - padding;

    if (scrim) {
      ctx.fillStyle = 'rgba(10, 10, 8, 0.55)';
      ctx.fillRect(0, Math.max(0, startY - padding / 2), width, blockHeight + padding);
    }

    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
    ctx.shadowBlur = style === 'shadow' ? 18 : 0;
    ctx.shadowOffsetY = style === 'shadow' ? 4 : 0;
    lines.forEach((line, index) => {
      const y = startY + index * lineHeight;
      if (style === 'outline') {
        ctx.lineWidth = Math.max(2, fontSize / 14);
        ctx.strokeStyle = '#16150F';
        ctx.strokeText(line, padding, y);
      }
      ctx.fillText(line, padding, y);
    });
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  }, [aspect, headline, fontSize, placement, color, style, scrim]);

  // Load the image, then (re)draw whenever any control changes.
  useEffect(() => {
    if (!image) {
      imageRef.current = null;
      draw();
      return;
    }
    const img = new Image();
    img.onload = () => {
      imageRef.current = img;
      draw();
    };
    img.src = image;
  }, [image, draw]);

  async function handleGenerate(useEditPrompt) {
    setBusy(true);
    setError('');
    try {
      const result = await generateThumbnail({
        topic: campaign.topic,
        audience: campaign.audience,
        platform: campaign.platform,
        goal: campaign.goal,
        tone: campaign.tone,
        thumbnail: headline,
        editPrompt: useEditPrompt ? editPrompt : ''
      });
      setImage(result.image);
      // Report the image back so the Studio can embed it in the PDF brief.
      if (onImageChange) onImageChange(result.image);
    } catch (err) {
      setError(err.message || 'Thumbnail generation failed.');
    } finally {
      setBusy(false);
    }
  }

  function handleExport() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `creatoros-thumbnail-${aspectKey.toLowerCase()}.png`;
      link.click();
      URL.revokeObjectURL(url);
    }, 'image/png');
  }

  return (
    <div className="modal-backdrop editor-backdrop" onClick={onClose}>
      <div className="modal editor-modal" onClick={(event) => event.stopPropagation()}>
        <div className="editor-head">
          <div>
            <span className="eyebrow">Thumbnail editor</span>
            <h2>{campaign?.title || 'Thumbnail'}</h2>
          </div>
          <button className="modal-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="editor-grid">
          <div className="editor-canvas-wrap">
            <canvas ref={canvasRef} className="editor-canvas" />
            {!image && !busy && (
              <p className="editor-empty">
                No image yet — generate one to see your headline on it.
              </p>
            )}
          </div>

          <div className="editor-controls">
            <button
              className="btn btn-primary btn-block"
              onClick={() => handleGenerate(false)}
              disabled={busy}
            >
              {busy ? 'Generating…' : image ? 'Generate a new image' : 'Generate thumbnail image'}
            </button>

            <label>
              Redirection (optional)
              <input
                type="text"
                value={editPrompt}
                onChange={(event) => setEditPrompt(event.target.value)}
                placeholder="e.g. warmer colours, a desk setup, morning light"
              />
            </label>
            <button
              className="btn btn-ghost btn-block"
              onClick={() => handleGenerate(true)}
              disabled={busy || !editPrompt.trim()}
            >
              Regenerate with direction
            </button>

            <label>
              Headline
              <input
                type="text"
                value={headline}
                onChange={(event) => setHeadline(event.target.value)}
                placeholder="Short headline for the thumbnail"
              />
            </label>

            <label>
              Size — {fontSize}px
              <input
                type="range"
                min="48"
                max="160"
                step="4"
                value={fontSize}
                onChange={(event) => setFontSize(Number(event.target.value))}
              />
            </label>

            <div className="control-row">
              <label>
                Placement
                <select value={placement} onChange={(event) => setPlacement(event.target.value)}>
                  <option value="top">Top</option>
                  <option value="center">Centre</option>
                  <option value="bottom">Bottom</option>
                </select>
              </label>
              <label>
                Format
                <select value={aspectKey} onChange={(event) => setAspectKey(event.target.value)}>
                  {Object.entries(ASPECTS).map(([key, value]) => (
                    <option key={key} value={key}>{value.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="control-row">
              <label>
                Text style
                <select value={style} onChange={(event) => setStyle(event.target.value)}>
                  <option value="shadow">Shadow</option>
                  <option value="clean">Clean</option>
                  <option value="outline">Outline</option>
                </select>
              </label>
              <label className="check-label">
                <input
                  type="checkbox"
                  checked={scrim}
                  onChange={(event) => setScrim(event.target.checked)}
                />
                Dark band behind text
              </label>
            </div>

            <div>
              <span className="control-label">Text colour</span>
              <div className="swatches">
                {COLORS.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    className={`swatch${color === swatch.value ? ' swatch-active' : ''}`}
                    style={{ background: swatch.value }}
                    title={swatch.name}
                    aria-label={swatch.name}
                    onClick={() => setColor(swatch.value)}
                  />
                ))}
              </div>
            </div>

            {error && <p className="alert alert-error">{error}</p>}

            <button className="btn btn-dark btn-block" onClick={handleExport} disabled={!image}>
              Export PNG ↓
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
