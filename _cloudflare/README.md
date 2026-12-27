# KI-Zugriff für svb-brueckers.de

GitHub Pages veröffentlicht die Website, die Regeln in [robots.txt](../robots.txt), den [API-Katalog](../.well-known/api-catalog) und die [OpenAPI-Datei](../such-api/openapi.json). Der Worker ergänzt die HTTP-Antworten. Ein Commit allein aktiviert ihn bei Cloudflare noch nicht.

## Verhalten

- Die Startseite verlinkt den Katalog, die Suchdokumentation, die OpenAPI-Datei und die [Website-Beschreibung](../website.json) im HTTP-Header. Der Katalog erhält den Medientyp `application/linkset+json` mit dem Profil aus RFC 9727.
- Für die öffentlichen Inhaltsseiten liefert der Worker bei ausdrücklicher Anforderung von `text/markdown` eine Textfassung aus dem aktuellen HTML. Browser erhalten weiterhin HTML. Markdown wird nicht im gemeinsamen Cache gespeichert. Die Konvertierung nutzt weder ein KI-Modell noch einen externen Dienst.
- Die Website signalisiert mit `search=yes, ai-input=yes, ai-train=no`, dass Suchdienste und KI-Antworten erwünscht sind und Modelltraining abgelehnt wird. Technische Sperren werden separat in Cloudflare verwaltet.
- Der Worker stellt keine Registrierung bereit. Die öffentliche Cloudflare-Suche funktioniert ohne Konto. Die Suche selbst, die Statistik, Formulare und Dateien werden nicht umgewandelt.
- Die Route für die Startseite gilt für die kanonische URL ohne Abfrageparameter. Aufrufe mit Werbeparametern landen weiterhin direkt bei der Website.

## Aktivieren und testen

Bei Cloudflare vorab die Worker-Routen der Zone prüfen. Belegte Routen nicht überschreiben. Das Verzeichnis enthält einen eigenständigen Worker ohne Zugangsdaten. Die folgenden Befehle im Verzeichnis `_cloudflare` mit Node.js 22 oder 24 ausführen.

```sh
npm install --no-save --no-package-lock miniflare@4.20260730.0
node test.mjs
npx wrangler@4 login
npx wrangler@4 deploy --dry-run
npx wrangler@4 deploy
```

Alternativ im Cloudflare-Dashboard unter **Workers & Pages** einen Worker namens `svb-agent-discovery` erstellen. Den Inhalt von [worker.js](worker.js) einfügen, veröffentlichen und unter **Domains & Routes** die in [wrangler.jsonc](wrangler.jsonc) aufgeführten Routen der Zone zuordnen. Eine öffentliche Vorschau ist nicht erforderlich. Bei der Auswahl des Fehlermodus für die öffentlichen Seiten „Fail open“ wählen, damit der Ursprungsserver bei ausgeschöpftem Kontingent erreichbar bleibt.

## Live-Kontrolle

```sh
curl -sSI https://svb-brueckers.de/
curl -sSI https://svb-brueckers.de/.well-known/api-catalog
curl -sS -i -H 'Accept: text/markdown' https://svb-brueckers.de/ | head -40
curl -fsS --json '{"url":"https://svb-brueckers.de"}' https://isitagentready.com/api/scan |
  jq '.checks | [.botAccessControl.contentSignals, .discovery.apiCatalog, .discoverability.linkHeaders, .contentAccessibility.markdownNegotiation] | map({status, message})'
```

Die vier geprüften Einträge sollten nach Aktivierung jeweils `pass` melden. Den Medientyp des API-Katalogs separat prüfen, da der Scanner auch einen als Binärdatei ausgelieferten Katalog lesen kann.

Zum Zurücksetzen nur die neu angelegten Routen für `svb-agent-discovery` entfernen. Die Website und der Katalog bleiben bei GitHub Pages erreichbar.
