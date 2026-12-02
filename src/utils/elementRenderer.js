/**
 * Renders vector shapes, gradient banners, emojis, and wallpapers to crisp PNG data URLs.
 */
export function renderElementToDataUrl(config) {
  const {
    kind = 'shape', // 'shape' | 'emoji' | 'wallpaper'
    shape = 'rounded', // 'rect' | 'rounded' | 'circle' | 'star' | 'triangle' | 'arrow' | 'gradient-banner'
    fillColor = '#4F46E5',
    fillColor2 = '#06B6D4',
    borderColor = '#FFFFFF',
    borderWidth = 6,
    borderRadius,
    opacity = 1,
    width = 600,
    height = 600,
    emoji = '⭐',
    wallpaperId = 'ocean'
  } = config;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = Math.max(0.05, Math.min(1, opacity));

  if (kind === 'emoji') {
    const fontSize = Math.round(Math.min(width, height) * 0.78);
    ctx.font = `${fontSize}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, width / 2, height / 2 + fontSize * 0.05);
    return canvas.toDataURL('image/png');
  }

  if (kind === 'wallpaper') {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    if (wallpaperId === 'ocean') {
      grad.addColorStop(0, '#0F172A');
      grad.addColorStop(0.5, '#0E7490');
      grad.addColorStop(1, '#1E3A8A');
    } else if (wallpaperId === 'sunset') {
      grad.addColorStop(0, '#4C1D95');
      grad.addColorStop(0.5, '#DB2777');
      grad.addColorStop(1, '#F59E0B');
    } else if (wallpaperId === 'galaxy') {
      grad.addColorStop(0, '#090B1A');
      grad.addColorStop(0.5, '#312E81');
      grad.addColorStop(1, '#7C3AED');
    } else if (wallpaperId === 'emerald') {
      grad.addColorStop(0, '#064E3B');
      grad.addColorStop(0.5, '#059669');
      grad.addColorStop(1, '#0F172A');
    } else if (wallpaperId === 'chalkboard') {
      grad.addColorStop(0, '#143326');
      grad.addColorStop(1, '#0B1F17');
    } else {
      grad.addColorStop(0, '#1E293B');
      grad.addColorStop(1, '#0F172A');
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle decorative geometric bokeh circles
    ctx.save();
    for (let i = 0; i < 14; i++) {
      const cx = ((i * 271) % width);
      const cy = ((i * 193) % height);
      const r = 60 + ((i * 47) % 180);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.05)' : 'rgba(56,189,248,0.06)';
      ctx.fill();
    }
    ctx.restore();
    return canvas.toDataURL('image/png');
  }

  // Vector shapes
  const pad = Math.max(8, borderWidth + 6);
  const w = width - pad * 2;
  const h = height - pad * 2;

  ctx.beginPath();
  if (shape === 'rect' || shape === 'rounded' || shape === 'pill') {
    const defaultPct = shape === 'pill' ? 100 : shape === 'rounded' ? 32 : 0;
    const pct = borderRadius !== undefined ? Math.max(0, Math.min(100, borderRadius)) : defaultPct;
    const r = (Math.min(w, h) / 2) * (pct / 100);
    ctx.roundRect(pad, pad, w, h, r);
  } else if (shape === 'circle') {
    ctx.ellipse(width / 2, height / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'triangle') {
    ctx.moveTo(width / 2, pad);
    ctx.lineTo(width - pad, height - pad);
    ctx.lineTo(pad, height - pad);
    ctx.closePath();
  } else if (shape === 'star') {
    const cx = width / 2;
    const cy = height / 2;
    const outerR = Math.min(w, h) / 2;
    const innerR = outerR * 0.44;
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI / 5) * i - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  } else if (shape === 'arrow') {
    const midY = height / 2;
    const shaftH = h * 0.36;
    const headX = pad + w * 0.58;
    ctx.moveTo(pad, midY - shaftH / 2);
    ctx.lineTo(headX, midY - shaftH / 2);
    ctx.lineTo(headX, pad);
    ctx.lineTo(width - pad, midY);
    ctx.lineTo(headX, height - pad);
    ctx.lineTo(headX, midY + shaftH / 2);
    ctx.lineTo(pad, midY + shaftH / 2);
    ctx.closePath();
  } else if (shape === 'gradient-banner') {
    ctx.roundRect(pad, pad, w, h, 16);
    const g = ctx.createLinearGradient(pad, 0, width - pad, 0);
    g.addColorStop(0, fillColor);
    g.addColorStop(0.55, fillColor);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fill();
    return canvas.toDataURL('image/png');
  }

  const grad = ctx.createLinearGradient(pad, pad, width - pad, height - pad);
  grad.addColorStop(0, fillColor);
  grad.addColorStop(1, fillColor2 || fillColor);
  ctx.fillStyle = grad;
  ctx.fill();

  if (borderWidth > 0) {
    ctx.lineWidth = borderWidth;
    ctx.strokeStyle = borderColor;
    ctx.stroke();
  }

  return canvas.toDataURL('image/png');
}
