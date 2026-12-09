export const TRANSITION_CATEGORIES = [
  { id: 'all', label: 'Todas' },
  { id: 'classic', label: 'Clássicas' },
  { id: 'slide', label: 'Deslizar' },
  { id: 'wipe', label: 'Cortinas' },
  { id: 'shape', label: 'Câmera & Formas' }
];

export const TRANSITIONS_CATALOG = [
  { id: 'none', name: 'Corte Direto', category: 'classic', xfade: null, desc: 'Sem transição' },
  { id: 'fade', name: 'Dissolver (Crossfade)', category: 'classic', xfade: 'fade', desc: 'Fusão suave entre trechos' },
  { id: 'fadeblack', name: 'Esmaecer Preto', category: 'classic', xfade: 'fadeblack', desc: 'Passagem pelo preto' },
  { id: 'fadewhite', name: 'Flash Branco', category: 'classic', xfade: 'fadewhite', desc: 'Flash de luz estilo CapCut' },
  { id: 'dissolve', name: 'Dissolver Granulado', category: 'classic', xfade: 'dissolve', desc: 'Transição pontilhada clássica' },

  { id: 'slideleft', name: 'Deslizar Esquerda', category: 'slide', xfade: 'slideleft', desc: 'Empurra para a esquerda' },
  { id: 'slideright', name: 'Deslizar Direita', category: 'slide', xfade: 'slideright', desc: 'Empurra para a direita' },
  { id: 'slideup', name: 'Deslizar Acima', category: 'slide', xfade: 'slideup', desc: 'Sobe para o próximo trecho' },
  { id: 'slidedown', name: 'Deslizar Abaixo', category: 'slide', xfade: 'slidedown', desc: 'Desce para o próximo trecho' },
  { id: 'smoothleft', name: 'Suave Esquerda', category: 'slide', xfade: 'smoothleft', desc: 'Deslizamento suave com fade' },
  { id: 'smoothright', name: 'Suave Direita', category: 'slide', xfade: 'smoothright', desc: 'Deslizamento suave reverso' },

  { id: 'wipeleft', name: 'Cortina Esquerda', category: 'wipe', xfade: 'wipeleft', desc: 'Revela da direita para esquerda' },
  { id: 'wiperight', name: 'Cortina Direita', category: 'wipe', xfade: 'wiperight', desc: 'Revela da esquerda para direita' },
  { id: 'wipeup', name: 'Cortina Acima', category: 'wipe', xfade: 'wipeup', desc: 'Revela de baixo para cima' },
  { id: 'wipedown', name: 'Cortina Abaixo', category: 'wipe', xfade: 'wipedown', desc: 'Revela de cima para baixo' },
  { id: 'horzopen', name: 'Abrir Horizontal', category: 'wipe', xfade: 'horzopen', desc: 'Abre do centro para os lados' },
  { id: 'vertopen', name: 'Abrir Vertical', category: 'wipe', xfade: 'vertopen', desc: 'Abre do centro para cima/baixo' },

  { id: 'circleopen', name: 'Círculo Abrir', category: 'shape', xfade: 'circleopen', desc: 'Íris circular abrindo' },
  { id: 'circleclose', name: 'Círculo Fechar', category: 'shape', xfade: 'circleclose', desc: 'Íris circular fechando' },
  { id: 'zoomin', name: 'Zoom Câmera', category: 'shape', xfade: 'zoomin', desc: 'Aproximação dinâmica' },
  { id: 'radial', name: 'Giro Radial', category: 'shape', xfade: 'radial', desc: 'Varredura em relógio 360°' },
  { id: 'pixelize', name: 'Pixelizar / Glitch', category: 'shape', xfade: 'pixelize', desc: 'Efeito mosaico digital' },
  { id: 'diagtl', name: 'Diagonal', category: 'shape', xfade: 'diagtl', desc: 'Corte diagonal dinâmico' }
];

export function getTransitionMeta(id) {
  return TRANSITIONS_CATALOG.find((t) => t.id === id) || TRANSITIONS_CATALOG[0];
}

const TRANSITION_USAGE_KEY = 'studiocut_transition_usage_v1';
const DEFAULT_TOP_TRANSITIONS = ['fade', 'dissolve', 'slideleft', 'wipeleft', 'zoomin'];

export function recordTransitionUsage(id) {
  if (!id || id === 'none') return;
  try {
    const raw = localStorage.getItem(TRANSITION_USAGE_KEY);
    const counts = raw ? JSON.parse(raw) : {};
    counts[id] = (Number(counts[id]) || 0) + 1;
    localStorage.setItem(TRANSITION_USAGE_KEY, JSON.stringify(counts));
  } catch (e) {}
}

export function getTopTransitions(limit = 5) {
  let counts = {};
  try {
    const raw = localStorage.getItem(TRANSITION_USAGE_KEY);
    if (raw) counts = JSON.parse(raw) || {};
  } catch (e) {}

  const valid = TRANSITIONS_CATALOG.filter((t) => t.id !== 'none');
  const sorted = [...valid].sort((a, b) => {
    const diff = (Number(counts[b.id]) || 0) - (Number(counts[a.id]) || 0);
    if (diff !== 0) return diff;
    const defA = DEFAULT_TOP_TRANSITIONS.indexOf(a.id);
    const defB = DEFAULT_TOP_TRANSITIONS.indexOf(b.id);
    if (defA !== -1 && defB !== -1) return defA - defB;
    if (defA !== -1) return -1;
    if (defB !== -1) return 1;
    return 0;
  });
  return sorted.slice(0, limit);
}
