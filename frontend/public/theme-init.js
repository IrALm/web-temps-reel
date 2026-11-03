// Applique le thème choisi avant le premier rendu (évite un flash clair en mode sombre).
// Fichier séparé plutôt que script en ligne : la CSP n'autorise que `script-src 'self'`.
try {
  var t = localStorage.getItem('rc-theme');
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
} catch (e) {}
