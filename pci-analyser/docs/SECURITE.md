# Sécurité

L'outil manipule des données réseau confidentielles et n'a pas d'authentification utilisateur (usage mono-poste) — les mesures ci-dessous compensent l'absence d'authentification par un durcissement de l'exposition et des entrées.

| Mécanisme | Détail |
|---|---|
| Jeton d'accès local | Généré côté serveur (`secrets.token_urlsafe`), requis dans le header `X-Local-Token` pour tout appel `/api/*`. Empêche un autre processus du même poste d'appeler l'API à l'insu de l'utilisateur (l'API tourne sur un port loopback joignable par tout process local). |
| Rate limiting | `slowapi`, 200 requêtes/minute par défaut. |
| CORS | Restreint aux origines explicitement autorisées (port dynamique en mode desktop). |
| Headers de sécurité | CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `X-XSS-Protection`, `Referrer-Policy`, `Permissions-Policy`. |
| Documentation API désactivée par défaut | `/api/docs`, `/api/redoc`, `/api/openapi.json` — évite d'exposer toute la structure de l'API à qui atteint le port local. Activable via `PCI_ENABLE_DOCS=true` en dev. |
| Liaison réseau loopback par défaut | `127.0.0.1` ; exposition réseau (`0.0.0.0`) nécessite une action explicite via `HOST`. |
| Validation des fichiers uploadés | Extension autorisée, type MIME, **signature binaire réelle** (magic bytes ZIP/OLE2 pour Excel, détection d'octet nul pour CSV binaire déguisé), lecture bornée par blocs de 1 Mo pour éviter l'épuisement mémoire. |
| Anti-injection de formule CSV/Excel | Préfixe d'apostrophe sur les champs texte commençant par `=+-@\t\r` avant tout export (protection OWASP "CSV Injection"). |
| Anti zip-bomb | Vérification de la taille décompressée annoncée (limite 2 Go) avant extraction d'un import `.pciproj`. |
| Anti path-traversal | Les noms de fichiers restaurés depuis un `.pciproj` sont assainis (`Path(...).name`) avant écriture sur disque. |

## Points d'attention pour un contributeur

- Ne jamais activer `PCI_ENABLE_DOCS` ni exposer `HOST=0.0.0.0` en usage réel sans avoir évalué les conséquences (les données manipulées sont sensibles).
- Toute nouvelle route qui accepte un upload doit passer par les mêmes contrôles que les routes existantes de `api/routers/analysis.py` (extension + signature binaire + taille bornée).
- Tout nouvel export doit neutraliser l'injection de formule sur les champs texte libres (voir `_csv_safe` dans `services/analysis_service.py`).
