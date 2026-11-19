const vars = {
  light: {
    '--bg': '#f5f7fa',
    '--surface': '#ffffff',
    '--surface-2': '#edf2f8',
    '--ink': '#1d2738',
    '--muted': '#6b7585',
    '--primary': '#102b62',
    '--on-primary': '#ffffff',
    '--accent': '#b87963',
    '--side-bg': '#091d46',
    '--side-ink': '#d9dfeb',
    '--side-muted': '#8e9ab3'
  },
  dark: {
    '--bg': '#151719',
    '--surface': '#222426',
    '--surface-2': '#2b2d2f',
    '--ink': '#f1ece2',
    '--muted': '#b0ada5',
    '--primary': '#efe8db',
    '--on-primary': '#151719',
    '--accent': '#d4a38d',
    '--side-bg': '#101213',
    '--side-ink': '#e9e3d6',
    '--side-muted': '#8f8c85'
  }
};

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(ch => ch + ch).join('') : h;
  return { r: parseInt(full.slice(0, 2), 16), g: parseInt(full.slice(2, 4), 16), b: parseInt(full.slice(4, 6), 16) };
}

function linearize(channel) {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const { r, g, b } = hexToRgb(hex);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrast(hexA, hexB) {
  const L1 = luminance(hexA);
  const L2 = luminance(hexB);
  const lighter = Math.max(L1, L2);
  const darker = Math.min(L1, L2);
  return (lighter + 0.05) / (darker + 0.05);
}

for (const [theme, palette] of Object.entries(vars)) {
  console.log(`\nTHEME ${theme}`);
  const pairs = [
    ['--ink', '--bg'],
    ['--muted', '--surface'],
    ['--muted', '--bg'],
    ['--primary', '--surface'],
    ['--primary', '--bg'],
    ['--on-primary', '--primary'],
    ['--accent', '--surface'],
    ['--side-ink', '--side-bg'],
    ['--side-muted', '--side-bg'],
    ['--ink', '--surface'],
    ['--muted', '--surface-2'],
    ['--primary', '--on-primary']
  ];
  for (const [fgKey, bgKey] of pairs) {
    const ratio = contrast(palette[fgKey], palette[bgKey]);
    console.log(`${fgKey} on ${bgKey}: ${ratio.toFixed(2)}:1`);
  }
}
