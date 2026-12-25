// Neutrale, stilisierte Platzhalter-Pflanzen. Eigene Formen, ViewBox 256x256,
// keine Gesichter, keine Augen, keine Zaehne, keine Krabbeltier-Formen.
// Statische, vertrauenswuerdige Strings. Farben kommen aus CSS-Tokens je Karte.

const ART = {
  bellbloom:
    '<path class="st" d="M128 168 V230"/>' +
    '<path class="f2 o" d="M128 214 C150 192 174 194 188 202 C172 226 148 226 128 214Z"/>' +
    '<path class="f1 o" d="M128 48 C84 48 78 108 60 152 H196 C178 108 172 48 128 48Z"/>' +
    '<circle class="f2 o" cx="128" cy="168" r="13"/>',
  dewleaf:
    '<path class="f1 o" d="M54 196 C52 116 110 62 202 54 C208 132 156 202 54 196Z"/>' +
    '<path class="st" d="M66 186 L170 92"/>' +
    '<path class="f2 o" d="M196 150 C196 150 176 178 176 192 a20 20 0 0 0 40 0 C216 178 196 150 196 150Z"/>',
  sunfan:
    '<rect class="f2 o" x="116" y="196" width="24" height="38" rx="10"/>' +
    '<path class="f1 o" d="M128 204 L40 118 A124 124 0 0 1 216 118 Z"/>' +
    '<path class="st" d="M128 204 V84 M128 204 L66 140 M128 204 L190 140"/>',
  shadepetal:
    '<path class="st" d="M128 196 V234"/>' +
    '<path class="f1 o" d="M52 84 C52 168 98 212 128 212 C158 212 204 168 204 84 C172 128 84 128 52 84Z"/>' +
    '<path class="f2 o" d="M128 112 C146 112 160 124 164 138 C148 142 132 136 128 112Z"/>',
  nectarflask:
    '<path class="f1 o" d="M84 78 H172 C168 108 198 134 198 166 C198 206 166 230 128 230 C90 230 58 206 58 166 C58 134 88 108 84 78Z"/>' +
    '<path class="f2 o" d="M70 78 C86 40 170 40 186 78 Z"/>' +
    '<path class="f2 o" d="M128 142 C128 142 110 166 110 178 a18 18 0 0 0 36 0 C146 166 128 142 128 142Z"/>',
  dewshield:
    '<path class="f1 o" d="M58 188 C46 132 66 92 88 70 C100 112 112 150 128 188Z"/>' +
    '<path class="f1 o" d="M198 188 C210 132 190 92 168 70 C156 112 144 150 128 188Z"/>' +
    '<path class="f1 o" d="M96 188 C92 128 112 82 128 54 C144 82 164 128 160 188Z"/>' +
    '<rect class="f2 o" x="50" y="188" width="156" height="26" rx="13"/>',
};

export function artSvg(cardId) {
  return (
    '<svg class="art" viewBox="0 0 256 256" aria-hidden="true" focusable="false" data-card="' +
    cardId + '">' + (ART[cardId] ?? "") + "</svg>"
  );
}

export const RARITY_SYMBOL = { "häufig": "\u25CF", "ungewöhnlich": "\u25C6", "selten": "\u2605" };
