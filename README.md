# Wooptastic Games

© Bernhard Stiegler / Wooptastic Entertainment

Öffentlicher Spielekatalog. Studiostandards: 0 % Werbung, 0 % MTX, 0 % Pay-to-Win, 0 % externe Tracker, 100 % Offline und strikter Phobieschutz.

Entpackte Einzeldateien hochladen: `games/<id>/index.html` und `covers/<id>.png`. Der Katalog führt die vorgesehenen Veröffentlichungen. Fehlende Builds werden im Quality Gate gemeldet und der Loader bietet sie erst nach Bereitstellung zum Spielen an.

## Workflow: Preview zuerst, dann main

1. Änderungen immer auf einem eigenen Branch (z. B. `preview` oder `fix/<thema>`) committen, nie direkt auf `main`.
2. Push auf diesen Branch (oder ein Pull Request gegen `main`) löst automatisch ein **Preview-Deployment** auf Cloudflare Pages aus (eigene, nicht-öffentlich beworbene URL) – siehe `.github/workflows/preview-and-deploy.yml`.
3. Erst nach Prüfung der Preview und Freigabe wird der Branch per Pull Request in `main` gemergt. Dieser Merge löst automatisch das **Produktions-Deployment** auf www.wooptastic.com aus.
4. Die bestehende `woop-quality-gate.yml`-Prüfung (Katalog-Validierung, keine externen URLs/Tracker, keine KI-Hinweise) läuft auf jedem Push/PR unabhängig weiter.
