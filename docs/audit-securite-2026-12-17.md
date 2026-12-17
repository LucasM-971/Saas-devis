# Rapport d'audit de sécurité : Quottra (API FastAPI + widget + dashboard)

Date : 17/12/2026. Cible : backend `localhost:8000` (Docker, environnement de dev), branche `relances-reponses-devis`, y compris les changements non commités (offres de devis, assistant interne).

## 1. Synthèse

**Ce qui a été testé.** J'ai inventorié les 113 routes de `backend/app/api/v1`. 16 d'entre elles n'exigent pas de compte : login, webhooks Stripe et Resend, widget de chat, liens publics de devis, invitations, statistiques. J'ai aussi relevé les quatre rôles (owner > admin > member > viewer), les autorisations par document (`DocumentGrant`) et les quatre points d'upload (import de devis, photo du chat, formulaire de contact, images de modèle).

**Comment.**
- Lecture du code : dépendances d'auth (`api/deps.py`), contrôle d'accès route par route (`company_id`, `document_allowed`), requêtes SQL, gestion des uploads, configuration et secrets.
- Tests dynamiques avec curl. J'ai créé deux comptes de test (`audit-owner@example.com`, `audit-viewer@example.com`), donné au second le rôle *viewer* dans l'entreprise du premier, et inséré une conversation de test. Chaque route sensible a été appelée sans token, avec un rôle insuffisant et avec l'identifiant d'une autre entreprise.
- Vérification des dépendances (`npm audit`) et de l'historique git à la recherche de secrets.

**Résultat.** Le niveau de sécurité est bon. Il y a **3 constats** : 1 de sévérité moyenne et 2 de sévérité basse. Aucune faille critique ni haute n'a été trouvée : pas d'IDOR entre entreprises, pas d'injection SQL, pas de contournement d'authentification.

| # | Faille | Route | Sévérité |
|---|---|---|---|
| C1 | Contrôle d'accès incomplet : transcript lisible sans autorisation sur le document | `GET /api/v1/conversations/{id}` | Moyenne |
| C2 | Énumération des comptes | `POST /api/v1/auth/register` | Basse |
| C3 | Type de fichier déclaré par le client accepté sans vérification | `POST /api/v1/contact` | Basse |

## 2. Les constats

### C1 · Contrôle d'accès incomplet, `GET /api/v1/conversations/{id}`

- **Sévérité :** moyenne. La route expose des données personnelles de prospects (nom, adresse, téléphone, budget) à des membres que le propriétaire n'a pas autorisés. Ce sont des membres de la même entreprise, donc la fuite reste interne.
- **Étapes :**
  1. Se connecter avec un compte *viewer* de l'entreprise 12, ou un *member* sans autorisation sur cette conversation.
  2. `GET /api/v1/conversations/51` avec `X-Company-Id: 12`.
- **Preuve** (données de test) :
  ```
  curl localhost:8000/api/v1/conversations/51 -H "Authorization: Bearer <token viewer>" -H "X-Company-Id: 12"
  HTTP 200
  {"id":"51","status":"completed","messages":[{"role":"user",
   "content":"Bonjour, Jean Dupont, 12 rue Test 75001, 06 00 00 00 00, budget 8000 euros","photoId":null}], ...}
  ```
  Avec le même compte, la photo de cette conversation (`/conversations/51/photos/{id}`) renvoie bien 404. Le PDF d'un devis renvoie 403 sans autorisation. L'application prévoit donc bien des autorisations par document de type `conversation`, mais elles ne protègent que les photos, pas le texte.
- **Impact :** n'importe quel membre ou lecteur peut lire tous les échanges du widget, avec les coordonnées et les budgets des clients, alors que le propriétaire a restreint cette conversation.
- **Correctif :** dans `backend/app/api/v1/conversations.py:19`, refuser l'accès quand l'autorisation manque, au lieu de masquer seulement les photos :
  ```python
  if not document_allowed(db, membership, "conversation", conversation_id):
      raise HTTPException(status.HTTP_403_FORBIDDEN, "Accès à la conversation requis")
  ```
- **Statut : corrigé.** Correctif appliqué dans `conversations.py`, avec le test `test_transcript_requiert_l_autorisation_du_dossier` (viewer → 403, member sans autorisation → 403, member autorisé → 200). Contre-preuve rejouée : le viewer reçoit maintenant `HTTP 403 {"code":90403}`, l'owner reçoit toujours 200.

### C2 · Énumération des comptes, `POST /api/v1/auth/register`

- **Sévérité :** basse. On apprend seulement qu'un e-mail a un compte : pas d'accès aux données ni au compte.
- **Étapes :** envoyer une inscription avec l'e-mail visé.
- **Preuve :**
  ```
  POST /api/v1/auth/register {"email":"audit-owner@example.com", ...}  → HTTP 409 {"code":10005}
  POST /api/v1/auth/register {"email":"nouveau@example.com", ...}      → HTTP 201
  ```
- **Impact :** un attaquant peut savoir si une adresse (un artisan, un concurrent) est cliente de Quottra, et mieux cibler son hameçonnage. Le débit est limité par `_auth_rate_limit`, ce qui ralentit l'énumération en masse.
- **Correctif :** dans `auth.py:135`, toujours répondre de la même façon (par exemple 202 « vérifiez votre boîte mail »). Si le compte existe déjà, envoyer à cette adresse un e-mail « vous avez déjà un compte » au lieu de renvoyer 409.
- **Statut : corrigé.**
  - `POST /auth/register` répond toujours `202 {"verification_required":true}`, sans session. Le mot de passe est haché dans les deux cas pour que le temps de réponse soit le même, et les e-mails partent en arrière-plan.
  - Si l'adresse existe déjà, son titulaire reçoit « Vous avez déjà un compte » avec un lien de réinitialisation.
  - La connexion d'un compte non confirmé renvoie le même `401 {"code":10004}` qu'un mauvais mot de passe. Sans ça, il suffirait de s'inscrire puis de se connecter pour savoir si l'adresse existait.
  - Réinitialiser son mot de passe confirme aussi l'adresse : c'est le recours pour les anciens comptes jamais confirmés.
  - Côté dashboard, l'écran « Vérifiez votre boîte mail » s'affiche après l'inscription.
  - Test ajouté : `test_register_ne_revele_pas_un_compte_existant`.
  - Contre-preuve rejouée : une adresse existante et une adresse nouvelle donnent toutes deux `HTTP 202 {"verification_required":true}`. La connexion d'un compte nouveau non confirmé et celle d'une adresse inconnue donnent toutes deux `HTTP 401 {"code":10004}`.

### C3 · Type de fichier non vérifié, `POST /api/v1/contact`

- **Sévérité :** basse. Il faut un compte connecté, et le débit est limité. La cible est la boîte du support, pas les clients.
- **Étapes :** envoyer un fichier avec un faux `Content-Type`, par exemple `payload.exe` déclaré `video/mp4` :
  ```
  curl -X POST localhost:8000/api/v1/contact -H "Authorization: Bearer <token>" \
    -F subject=Bug -F message="voir la vidéo jointe" -F "files=@payload.exe;type=video/mp4;filename=bug.mp4"
  ```
- **Preuve :** par lecture du code. `contact.py:26-59` ne contrôle que `upload.content_type`, qui est fourni par le client, et transmet tels quels le contenu et le nom du fichier en pièce jointe. **Je n'ai pas rejoué la requête en direct :** en local `EMAIL_MODE=smtp`, elle aurait envoyé un vrai e-mail au support.
- **Impact :** n'importe quel inscrit peut faire arriver un exécutable ou un document piégé, sous un nom anodin, dans la messagerie du support.
- **Correctif :** vérifier la signature réelle du fichier (magic bytes : `%PDF-`, JPEG/PNG/WebP via Pillow comme dans `chat.py:_normalize_photo`, MP4 `ftyp`), réécrire le nom (`piece-jointe-1.mp4`) et refuser tout le reste.
- **Statut : corrigé.**
  - `contact.py` détermine le type d'après la signature du contenu : PDF, PNG, JPEG, GIF, WebP, HEIC/HEIF, MP4/MOV, WebM. Le `Content-Type` et le nom envoyés par le client sont ignorés.
  - Le nom de chaque pièce jointe est réécrit en `piece-jointe-N.<ext>`.
  - Tests ajoutés : un exécutable déguisé est refusé avec 400 et rien n'est envoyé, un HTML déclaré comme image est refusé, et les pièces jointes valides sont renommées.
  - Contre-preuve rejouée en direct, sans envoi d'e-mail : `payload.exe` déclaré `video/mp4` donne `HTTP 400 {"code":90400}`.

## 3. Ce qui résiste

Ces tests ont été faits et la protection tient :

- **Authentification obligatoire :** sans token, 401 (`GET /conversations/51` → `{"code":10001}`).
- **Isolation entre entreprises :** conversation d'une autre entreprise → 404. `X-Company-Id` d'une entreprise dont on n'est pas membre → 403. Toutes les lectures par id filtrent sur `company_id`.
- **Rôles :** un *viewer* qui tente d'écrire (`POST /assistant`) reçoit 403. Les actions sensibles exigent owner ou admin, ou une ré-authentification récente.
- **Connexion :** même réponse pour un e-mail inconnu et un mauvais mot de passe (401 `10004` dans les deux cas). Verrouillage après 5 échecs, 2FA disponible, mots de passe en Argon2id (15 caractères minimum).
- **Jetons :** JWT HS256 avec algorithme imposé. Révocation par `token_version` et par session serveur. Les cookies de session exigent l'origine du dashboard (protection CSRF).
- **Liens publics de devis :** jeton de 256 bits stocké haché, code de décision de 72 bits valable 15 minutes, limite de débit par IP et par devis, lien révoqué après la décision.
- **Webhooks :** signature HMAC vérifiée (Resend/Svix avec fenêtre de 5 minutes, Stripe), événements dédoublonnés.
- **Uploads d'images :** les photos du chat sont réencodées en JPEG (EXIF supprimé, limite de pixels, protection contre les bombes de décompression). Les images de modèle sont validées par Pillow. L'import de devis passe par un processus isolé, avec une taille maximale de 5 Mo.
- **SQL :** uniquement de l'ORM SQLAlchemy. Aucune requête construite par concaténation de chaînes.
- **Secrets :** `.env` exclus de git. Rien de réel dans l'historique, seulement des `sk_test_x` dans les tests. Au démarrage en production, l'application refuse une `SECRET_KEY` faible, des identifiants SQL ou SMTP par défaut, la limite de débit désactivée ou le mode simulation de Stripe.
- **En-têtes et CORS :** une origine étrangère est refusée (400). HSTS, `nosniff`, `X-Frame-Options: DENY` et une CSP stricte (Caddy). Swagger est désactivé en production.
- **Widget :** aucun texte venant du serveur n'est injecté en `innerHTML`, seulement des icônes constantes, donc pas de XSS.
- **Dépendances :** `npm audit --omit=dev` (dashboard) ne trouve aucune vulnérabilité. `pip-audit` n'est pas installé : je n'ai pas vérifié les dépendances Python.

*Données de test laissées en base :* les utilisateurs `audit-owner@example.com` et `audit-viewer@example.com`, l'adhésion viewer et la conversation 51 (entreprise 12).
