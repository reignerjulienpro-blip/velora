# Velora : lecteur Xtream Codes pour Android TV, Google TV et Fire TV

## 1. Fabriquer l'APK (une seule fois, depuis un ordinateur)
1. Créez un compte gratuit sur github.com, puis un dépôt **public** nommé `velora`.
2. Cliquez sur « uploading an existing file » et glissez **le contenu** du dossier `velora` (dézippé).
3. Le dossier `.github` est souvent masqué. S'il n'apparaît pas dans le dépôt :
   « Add file » > « Create new file », nom `.github/workflows/build.yml`, collez le contenu de ce fichier, validez.
4. Onglet **Actions** : attendez la coche verte. S'il n'y a aucune exécution : « Construire l'APK » > « Run workflow ».

## 2. Installer sur la TV
1. Installez l'application **Downloader** (par AFTVnews).
2. Autorisez Downloader à installer des applications inconnues (Paramètres de la TV > Applications / Sécurité).
   Sur Fire TV : Ma Fire TV > Options pour les développeurs > Installer des applications inconnues.
3. Dans Downloader, saisissez (en remplaçant VOTRE_PSEUDO) :
   `https://github.com/VOTRE_PSEUDO/velora/releases/latest/download/velora.apk`
4. Installez, ouvrez Velora, entrez l'URL du serveur, l'identifiant et le mot de passe Xtream.

## Télécommande
- Flèches et OK pour naviguer, Retour pour revenir.
- En direct : Haut/Bas ou CH+/CH- zapper, OK liste des chaînes, OK maintenu ou ☰ réglages, Gauche chaîne précédente, Droite programme, chiffres pour un numéro de chaîne.
- Films et séries : OK lecture/pause, gauche/droite reculer/avancer, haut ou bas pour les réglages (format d'image, langue, sous-titres).

## À savoir
- Replay : seulement les chaînes pour lesquelles le serveur Xtream enregistre les émissions, sur la durée qu'il conserve.
- Téléchargements : bouton « Télécharger » sur la fiche d'un film, flèche ⬇ à côté d'un épisode. Les fichiers restent sur la TV et sont effacés si l'application est désinstallée. Beaucoup d'abonnements n'autorisent qu'une connexion : évitez de regarder autre chose en ligne pendant un téléchargement.
- La mémoire tampon prend de l'avance pendant la lecture, selon la mémoire de la TV et le débit du fichier. Elle absorbe les coupures courtes, pas une connexion plus lente que la vidéo.
- La bande-annonce s'ouvre dans YouTube. Si le serveur n'en fournit pas, une recherche YouTube s'affiche.
- Profils, progression et « Ma liste » restent sur la TV (pas de synchronisation entre appareils).
- Le profil enfant n'affiche que les catégories dont le nom évoque l'enfance (Enfant, Jeunesse, Famille, Animation, Kids...).
  Ce n'est pas un contrôle parental : aucun code n'empêche de changer de profil.
- La clé `app/perso.keystore` est publique avec le dépôt : elle sert uniquement aux mises à jour de votre usage personnel.
  N'installez que les APK issus de votre propre dépôt.
- Aucun identifiant n'est écrit dans le code : ne les ajoutez jamais au dépôt.
- Velora ne fournit aucun contenu. Utilisez un abonnement autorisé à diffuser ses programmes.
