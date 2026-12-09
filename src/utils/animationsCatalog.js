export const ANIMATION_CATEGORIES = [
  { id: 'all', label: 'Todas' },
  { id: 'basic', label: 'Básicas' },
  { id: 'zoom', label: 'Zoom' },
  { id: 'slide', label: 'Deslizar' },
  { id: 'spin', label: 'Giro & Queda' },
  { id: 'wipe', label: 'Cortinas' }
];

export const ANIMATIONS_IN = [
  { id: 'none', name: 'Nenhuma', category: 'basic', desc: 'Sem animação de entrada' },
  { id: 'fade_in', name: 'Surgir (Fade In)', category: 'basic', desc: 'Aparece suavemente do escuro' },
  { id: 'blur_in', name: 'Desfoque → Nítido', category: 'basic', desc: 'Foca gradualmente ao entrar' },
  { id: 'flash_in', name: 'Flash Branco', category: 'basic', desc: 'Clarão rápido na entrada' },
  { id: 'zoom_in', name: 'Zoom In', category: 'zoom', desc: 'Cresce do centro para 100%' },
  { id: 'zoom_out_in', name: 'Zoom Out Suave', category: 'zoom', desc: 'Aproxima de 160% para 100%' },
  { id: 'pop_in', name: 'Pop / Salto', category: 'zoom', desc: 'Entrada elástica estilo CapCut' },
  { id: 'bounce_in', name: 'Pulso Elástico', category: 'zoom', desc: 'Salto com leve recuo' },
  { id: 'slide_left_in', name: 'Deslizar da Direita', category: 'slide', desc: 'Entra da direita para o centro' },
  { id: 'slide_right_in', name: 'Deslizar da Esquerda', category: 'slide', desc: 'Entra da esquerda para o centro' },
  { id: 'slide_up_in', name: 'Subir (de Baixo)', category: 'slide', desc: 'Sobe da base para o centro' },
  { id: 'slide_down_in', name: 'Descer (de Cima)', category: 'slide', desc: 'Desce do topo para o centro' },
  { id: 'drop_bounce_in', name: 'Queda com Quique', category: 'spin', desc: 'Cai do topo com quique suave' },
  { id: 'spin_in', name: 'Girar Entrando', category: 'spin', desc: 'Rotação de -180° até 0°' },
  { id: 'spin_zoom_in', name: 'Giro + Zoom', category: 'spin', desc: 'Gira e cresce simultaneamente' },
  { id: 'tilt_left_in', name: 'Inclinar Esquerda', category: 'spin', desc: 'Entra inclinado pela esquerda' },
  { id: 'tilt_right_in', name: 'Inclinar Direita', category: 'spin', desc: 'Entra inclinado pela direita' },
  { id: 'wipe_right_in', name: 'Cortina Esq → Dir', category: 'wipe', desc: 'Revela da esquerda para direita' },
  { id: 'wipe_left_in', name: 'Cortina Dir → Esq', category: 'wipe', desc: 'Revela da direita para esquerda' },
  { id: 'wipe_down_in', name: 'Cortina Cima → Baixo', category: 'wipe', desc: 'Revela de cima para baixo' },
  { id: 'wipe_up_in', name: 'Cortina Baixo → Cima', category: 'wipe', desc: 'Revela de baixo para cima' },
  { id: 'curtain_h_in', name: 'Abertura Horizontal', category: 'wipe', desc: 'Abre do centro para os lados' },
  { id: 'curtain_v_in', name: 'Abertura Vertical', category: 'wipe', desc: 'Abre do centro para cima/baixo' },
  { id: 'circle_in', name: 'Abertura Circular', category: 'wipe', desc: 'Íris circular abrindo no centro' }
];

export const ANIMATIONS_OUT = [
  { id: 'none', name: 'Nenhuma', category: 'basic', desc: 'Sem animação de saída' },
  { id: 'fade_out', name: 'Desaparecer (Fade Out)', category: 'basic', desc: 'Escurece suavemente ao sair' },
  { id: 'blur_out', name: 'Desfocar Saindo', category: 'basic', desc: 'Perde foco gradualmente' },
  { id: 'flash_white_out', name: 'Flash Branco', category: 'basic', desc: 'Clarão branco na saída' },
  { id: 'zoom_in_out', name: 'Zoom In Saindo', category: 'zoom', desc: 'Avança para 160% e some' },
  { id: 'zoom_out_out', name: 'Encolher (Zoom Out)', category: 'zoom', desc: 'Diminui até desaparecer' },
  { id: 'pop_out', name: 'Salto e Encolher', category: 'zoom', desc: 'Pequeno impulso antes de sumir' },
  { id: 'slide_left_out', name: 'Sair para Esquerda', category: 'slide', desc: 'Desliza para fora à esquerda' },
  { id: 'slide_right_out', name: 'Sair para Direita', category: 'slide', desc: 'Desliza para fora à direita' },
  { id: 'slide_up_out', name: 'Subir Saindo', category: 'slide', desc: 'Desliza para fora pelo topo' },
  { id: 'slide_down_out', name: 'Cair para Baixo', category: 'slide', desc: 'Desliza para fora pela base' },
  { id: 'spin_out', name: 'Girar Saindo', category: 'spin', desc: 'Rotação de 0° até +180°' },
  { id: 'spin_zoom_out', name: 'Giro + Encolher', category: 'spin', desc: 'Gira e diminui ao sair' },
  { id: 'tilt_left_out', name: 'Inclinar e Cair Esq', category: 'spin', desc: 'Inclina para esquerda e cai' },
  { id: 'tilt_right_out', name: 'Inclinar e Cair Dir', category: 'spin', desc: 'Inclina para direita e cai' },
  { id: 'wipe_left_out', name: 'Fechar para Esquerda', category: 'wipe', desc: 'Cortina fecha à esquerda' },
  { id: 'wipe_right_out', name: 'Fechar para Direita', category: 'wipe', desc: 'Cortina fecha à direita' },
  { id: 'wipe_up_out', name: 'Fechar para Cima', category: 'wipe', desc: 'Cortina fecha para cima' },
  { id: 'wipe_down_out', name: 'Fechar para Baixo', category: 'wipe', desc: 'Cortina fecha para baixo' },
  { id: 'curtain_h_out', name: 'Fechar Horizontal', category: 'wipe', desc: 'Fecha das bordas ao centro' },
  { id: 'curtain_v_out', name: 'Fechar Vertical', category: 'wipe', desc: 'Fecha de cima/baixo ao centro' },
  { id: 'circle_out', name: 'Fechar Circular', category: 'wipe', desc: 'Íris circular fechando no centro' }
];

export function getAnimationMeta(direction, id) {
  const list = direction === 'out' ? ANIMATIONS_OUT : ANIMATIONS_IN;
  return list.find((a) => a.id === id) || list[0];
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t) => 0.45 * t + 0.55 * (t * t);
const easeOutBack = (t) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const easeOutBounce = (x) => {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) {
    const t = x - 1.5 / d1;
    return n1 * t * t + 0.75;
  }
  if (x < 2.5 / d1) {
    const t = x - 2.25 / d1;
    return n1 * t * t + 0.9375;
  }
  const t = x - 2.625 / d1;
  return n1 * t * t + 0.984375;
};

/**
 * Computes real-time transform/opacity/clipPath/filter values for a clip's
 * In and Out animations at `localTime` (seconds since clip start).
 */
export function computeClipAnimationFrame(clip, localTime, clipDur) {
  const res = {
    translateX: 0,
    translateY: 0,
    scale: 1,
    rotate: 0,
    opacity: 1,
    clipPath: undefined,
    blur: 0,
    flashColor: null,
    flashOpacity: 0,
    isActive: false
  };

  if (!clip || clipDur <= 0.05) return res;

  const animIn = clip.animIn && clip.animIn !== 'none' ? clip.animIn : null;
  const animOut = clip.animOut && clip.animOut !== 'none' ? clip.animOut : null;
  if (!animIn && !animOut) return res;

  let inDur = animIn ? Math.max(0.15, Number(clip.animInDur) || 0.6) : 0;
  let outDur = animOut ? Math.max(0.15, Number(clip.animOutDur) || 0.6) : 0;

  if (inDur + outDur > clipDur) {
    const ratio = clipDur / (inDur + outDur);
    inDur *= ratio;
    outDur *= ratio;
  }

  // Evaluate IN phase
  if (animIn && localTime >= 0 && localTime < inDur) {
    res.isActive = true;
    const raw = Math.min(1, Math.max(0, localTime / inDur));
    const e = easeOutCubic(raw);
    const inv = 1 - e;

    switch (animIn) {
      case 'fade_in':
        res.opacity = e;
        break;
      case 'blur_in':
        res.blur = inv * 14;
        res.opacity = Math.min(1, raw * 1.4);
        break;
      case 'flash_in':
        res.flashColor = '#ffffff';
        res.flashOpacity = Math.max(0, 1 - raw * 1.3);
        break;
      case 'zoom_in':
        res.scale = 0.35 + 0.65 * e;
        res.opacity = Math.min(1, raw * 1.5);
        break;
      case 'zoom_out_in':
        res.scale = 1.65 - 0.65 * e;
        res.opacity = Math.min(1, raw * 1.5);
        break;
      case 'pop_in': {
        const b = easeOutBack(raw);
        res.scale = 0.2 + 0.8 * b;
        res.opacity = Math.min(1, raw * 2.2);
        break;
      }
      case 'bounce_in': {
        const b = easeOutBounce(raw);
        res.scale = 0.45 + 0.55 * b;
        res.opacity = Math.min(1, raw * 2.2);
        break;
      }
      case 'slide_left_in':
        res.translateX = inv * 100;
        break;
      case 'slide_right_in':
        res.translateX = -inv * 100;
        break;
      case 'slide_up_in':
        res.translateY = inv * 100;
        break;
      case 'slide_down_in':
        res.translateY = -inv * 100;
        break;
      case 'drop_bounce_in': {
        const b = easeOutBounce(raw);
        res.translateY = -(1 - b) * 95;
        res.opacity = Math.min(1, raw * 2.5);
        break;
      }
      case 'spin_in':
        res.rotate = -180 * inv;
        res.scale = 0.35 + 0.65 * e;
        res.opacity = Math.min(1, raw * 1.6);
        break;
      case 'spin_zoom_in':
        res.rotate = -90 * inv;
        res.scale = 0.5 + 0.5 * e;
        res.opacity = Math.min(1, raw * 1.6);
        break;
      case 'tilt_left_in':
        res.rotate = -14 * inv;
        res.translateX = -inv * 65;
        res.opacity = Math.min(1, raw * 1.6);
        break;
      case 'tilt_right_in':
        res.rotate = 14 * inv;
        res.translateX = inv * 65;
        res.opacity = Math.min(1, raw * 1.6);
        break;
      case 'wipe_right_in':
        res.clipPath = `inset(0 ${inv * 100}% 0 0)`;
        break;
      case 'wipe_left_in':
        res.clipPath = `inset(0 0 0 ${inv * 100}%)`;
        break;
      case 'wipe_down_in':
        res.clipPath = `inset(0 0 ${inv * 100}% 0)`;
        break;
      case 'wipe_up_in':
        res.clipPath = `inset(${inv * 100}% 0 0 0)`;
        break;
      case 'curtain_h_in': {
        const pct = inv * 50;
        res.clipPath = `inset(0 ${pct}% 0 ${pct}%)`;
        break;
      }
      case 'curtain_v_in': {
        const pct = inv * 50;
        res.clipPath = `inset(${pct}% 0 ${pct}% 0)`;
        break;
      }
      case 'circle_in':
        res.clipPath = `circle(${e * 75}% at 50% 50%)`;
        break;
      default:
        break;
    }
    return res;
  }

  // Evaluate OUT phase
  if (animOut && localTime > clipDur - outDur && localTime <= clipDur) {
    res.isActive = true;
    const raw = Math.min(1, Math.max(0, (localTime - (clipDur - outDur)) / outDur));
    const e = easeInCubic(raw);

    switch (animOut) {
      case 'fade_out':
        res.opacity = 1 - e;
        break;
      case 'blur_out':
        res.blur = e * 14;
        res.opacity = Math.max(0, 1 - raw * 0.9);
        break;
      case 'flash_white_out':
        res.flashColor = '#ffffff';
        res.flashOpacity = Math.min(1, raw * 1.2);
        break;
      case 'zoom_in_out':
        res.scale = 1 + 0.65 * e;
        res.opacity = 1 - e;
        break;
      case 'zoom_out_out':
        res.scale = Math.max(0.05, 1 - 0.85 * e);
        res.opacity = 1 - e;
        break;
      case 'pop_out': {
        if (raw < 0.28) {
          res.scale = 1 + (raw / 0.28) * 0.14;
        } else {
          const p2 = (raw - 0.28) / 0.72;
          res.scale = Math.max(0.05, 1.14 * (1 - easeInCubic(p2)));
          res.opacity = Math.max(0, 1 - easeInCubic(p2));
        }
        break;
      }
      case 'slide_left_out':
        res.translateX = -e * 100;
        break;
      case 'slide_right_out':
        res.translateX = e * 100;
        break;
      case 'slide_up_out':
        res.translateY = -e * 100;
        break;
      case 'slide_down_out':
        res.translateY = e * 100;
        break;
      case 'spin_out':
        res.rotate = 180 * e;
        res.scale = Math.max(0.1, 1 - 0.7 * e);
        res.opacity = 1 - e;
        break;
      case 'spin_zoom_out':
        res.rotate = 90 * e;
        res.scale = Math.max(0.1, 1 - 0.65 * e);
        res.opacity = 1 - e;
        break;
      case 'tilt_left_out':
        res.rotate = -14 * e;
        res.translateX = -e * 65;
        res.translateY = e * 25;
        res.opacity = 1 - e;
        break;
      case 'tilt_right_out':
        res.rotate = 14 * e;
        res.translateX = e * 65;
        res.translateY = e * 25;
        res.opacity = 1 - e;
        break;
      case 'wipe_left_out':
        res.clipPath = `inset(0 ${e * 100}% 0 0)`;
        break;
      case 'wipe_right_out':
        res.clipPath = `inset(0 0 0 ${e * 100}%)`;
        break;
      case 'wipe_up_out':
        res.clipPath = `inset(0 0 ${e * 100}% 0)`;
        break;
      case 'wipe_down_out':
        res.clipPath = `inset(${e * 100}% 0 0 0)`;
        break;
      case 'curtain_h_out': {
        const pct = e * 50;
        res.clipPath = `inset(0 ${pct}% 0 ${pct}%)`;
        break;
      }
      case 'curtain_v_out': {
        const pct = e * 50;
        res.clipPath = `inset(${pct}% 0 ${pct}% 0)`;
        break;
      }
      case 'circle_out':
        res.clipPath = `circle(${(1 - e) * 75}% at 50% 50%)`;
        break;
      default:
        break;
    }
  }

  return res;
}
