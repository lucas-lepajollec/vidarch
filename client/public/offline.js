const texts = {
  en: ['VidArch cannot be reached', 'Check that your server is running and that this device is on the same network.', 'Try again'],
  fr: ['VidArch est injoignable', 'Vérifiez que votre serveur est allumé et que cet appareil est sur le même réseau.', 'Réessayer'],
  es: ['No se puede acceder a VidArch', 'Comprueba que tu servidor está encendido y que este dispositivo está en la misma red.', 'Reintentar'],
  de: ['VidArch ist nicht erreichbar', 'Prüfe, ob dein Server läuft und dieses Gerät im selben Netzwerk ist.', 'Erneut versuchen'],
};
const lang = (navigator.language || 'en').slice(0, 2);
const [title, body, retry] = texts[lang] || texts.en;
document.documentElement.lang = texts[lang] ? lang : 'en';
document.querySelector('h1').textContent = title;
document.querySelector('p').textContent = body;
const button = document.querySelector('button');
button.textContent = retry;
button.addEventListener('click', () => location.reload());
window.addEventListener('online', () => location.reload());
