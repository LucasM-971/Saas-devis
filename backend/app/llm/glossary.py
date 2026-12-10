"""Lexiques métier injectés dans le prompt du chat, selon les métiers de l'entreprise.

But : que l'assistant comprenne le vocabulaire des prospects (termes techniques,
abréviations, mots familiers) et pose la bonne question de quantité, sans se perdre.
Les définitions ne contiennent AUCUN prix : le chiffrage reste à la grille tarifaire.

Format d'une entrée : (terme et variantes, définition courte). Clés = identifiants de
métier de services/company_setup.METIERS.
"""

Glossary = list[tuple[str, str]]

MENUISERIE: Glossary = [
    # Éléments d'une fenêtre
    ("dormant / bâti / cadre", "partie fixe de la fenêtre, scellée ou vissée dans le mur."),
    ("ouvrant / vantail / battant", "partie mobile qui s'ouvre. Une fenêtre « 2 vantaux » a deux parties ouvrantes."),
    ("châssis", "dans le langage courant, la fenêtre entière ; techniquement, un ouvrant ou un fixe vitré."),
    ("fixe / châssis fixe", "partie vitrée qui ne s'ouvre pas."),
    ("imposte", "partie vitrée (souvent fixe) au-dessus d'une porte ou d'une fenêtre."),
    ("allège", "partie basse fixe sous une fenêtre, ou mur sous la fenêtre."),
    ("tableau", "épaisseur du mur sur les côtés de l'ouverture (là où se pose la fenêtre)."),
    ("appui / pièce d'appui / rejingot", "rebord bas de la fenêtre, côté extérieur, qui évacue l'eau."),
    ("feuillure", "rainure dans le mur ou le bâti où vient se loger la menuiserie."),
    ("crémone / poignée", "mécanisme de fermeture actionné par la poignée."),
    ("paumelle / gond", "charnière sur laquelle pivote un ouvrant ou une porte."),
    ("croisillons / petits bois", "barrettes décoratives qui divisent visuellement le vitrage."),
    ("joint", "bande souple qui assure l'étanchéité à l'air et à l'eau."),
    ("entrée d'air / grille de ventilation", "petite grille sur la fenêtre, liée à la VMC, à prévoir en neuf comme en rénovation."),
    # Types d'ouverture
    ("à la française", "ouverture classique vers l'intérieur, sur le côté."),
    ("oscillo-battant / OB", "s'ouvre à la française ou bascule en haut pour aérer."),
    ("à soufflet", "bascule vers l'intérieur par le haut (souvent salle de bain, cave)."),
    ("coulissant / baie coulissante", "ouvrants qui glissent sur un rail, sans débattement."),
    ("galandage", "coulissant dont les vantaux disparaissent dans le mur ou une cloison."),
    ("à l'anglaise", "ouverture vers l'extérieur."),
    ("porte-fenêtre", "fenêtre descendant jusqu'au sol, qui sert de passage."),
    ("baie vitrée", "grande ouverture vitrée, le plus souvent coulissante."),
    ("fenêtre de toit / Velux", "fenêtre posée dans la pente du toit (Velux est une marque)."),
    ("œil-de-bœuf", "petite fenêtre ronde ou ovale."),
    # Matériaux et vitrage
    ("PVC", "matériau plastique, isolant et économique, sans entretien."),
    ("alu / aluminium", "matériau fin et rigide, permet de grandes surfaces vitrées ; isolant s'il est à rupture de pont thermique (RPT)."),
    ("bois", "matériau traditionnel et isolant, demande un entretien (lasure, peinture)."),
    ("mixte bois-alu", "bois à l'intérieur, aluminium à l'extérieur."),
    ("double vitrage / DV", "deux vitres séparées par une lame d'air ou de gaz (souvent 4/16/4 = verre 4 mm / lame 16 mm / verre 4 mm)."),
    ("triple vitrage", "trois vitres ; plus isolant, plus lourd, utile surtout en climat froid ou en façade nord."),
    ("survitrage", "vitre ajoutée sur une fenêtre existante, solution d'appoint."),
    ("verre feuilleté / retardateur d'effraction / SP10", "verre de sécurité qui reste en place s'il casse."),
    ("verre dépoli / opaque / sablé", "verre qui laisse passer la lumière mais pas la vue (salle de bain)."),
    ("verre phonique / acoustique", "vitrage qui réduit le bruit (rue passante)."),
    ("Uw / Ug / Sw", "indices de performance : Uw isolation de la fenêtre entière, Ug du vitrage seul (plus c'est bas, mieux c'est), Sw apport solaire."),
    # Pose
    ("pose en rénovation / sur dormant existant", "on garde l'ancien dormant et on pose la nouvelle fenêtre dessus : rapide, sans gros travaux, mais on perd un peu de clair de vitrage."),
    ("dépose totale", "on retire toute l'ancienne fenêtre, dormant compris : meilleure finition et isolation, plus de travaux (reprises de maçonnerie, peinture)."),
    ("pose en applique / en tunnel / en feuillure", "position de la fenêtre dans l'épaisseur du mur (côté intérieur, au milieu, dans la feuillure)."),
    ("habillage / couvre-joint / tapée", "pièces de finition qui cachent la jonction mur / fenêtre ; la tapée complète l'épaisseur d'isolant."),
    ("cote / dimensions / largeur x hauteur", "mesures de l'ouverture ; pour une estimation, le nombre de fenêtres et leur taille approximative suffisent."),
    # Fermetures
    ("volet roulant / VR", "volet à lames qui s'enroule dans un coffre ; manuel (sangle, manivelle) ou motorisé (filaire, radio, solaire)."),
    ("coffre", "caisson qui contient le volet roulant enroulé ; intérieur, extérieur ou intégré à la fenêtre (monobloc)."),
    ("volet battant", "volet classique à deux battants qui se rabattent sur la façade."),
    ("persienne", "volet à lames qui se replie en accordéon dans le tableau."),
    ("brise-soleil orientable / BSO", "store extérieur à lames orientables."),
    ("lambrequin", "bandeau décoratif qui masque le haut d'un volet ou d'un store."),
    # Portes
    ("bloc-porte", "porte vendue avec son cadre (huisserie) prête à poser."),
    ("huisserie / chambranle", "cadre de la porte ; le chambranle est la moulure qui l'encadre."),
    ("porte d'entrée", "porte extérieure : isolation, sécurité (serrure multipoints) et étanchéité comptent."),
    ("porte intérieure / de communication", "porte entre deux pièces ; âme alvéolaire (légère), tubulaire ou pleine (phonique)."),
    ("porte coulissante / à galandage", "porte qui glisse le long du mur ou dans la cloison."),
    ("porte de garage", "sectionnelle (panneaux qui remontent au plafond), basculante, enroulable ou battante."),
    ("serrure multipoints / 3 points / 5 points", "serrure qui verrouille la porte en plusieurs endroits."),
    ("seuil / barre de seuil", "pièce au sol sous la porte ; seuil PMR = plat, accessible en fauteuil."),
    ("sens d'ouverture / poussant droit / gauche", "côté des charnières vu depuis le côté où l'on pousse la porte."),
    ("passage / dimension de porte", "largeur courante des portes intérieures : 63, 73, 83 ou 93 cm."),
    # Autres
    ("placard / dressing / agencement", "menuiserie intérieure sur mesure (portes de placard, étagères)."),
    ("escalier", "quart tournant, demi-tournant, droit ; marches, contremarches, limon, garde-corps."),
    ("garde-corps / rambarde", "protection contre les chutes (escalier, balcon, mezzanine)."),
    ("parquet / plinthe", "revêtement de sol en bois / bande de finition en bas des murs."),
    ("MaPrimeRénov' / CEE / RGE", "aides à la rénovation énergétique ; l'entreprise doit être certifiée RGE. Ne promets jamais d'aide : l'équipe vérifiera l'éligibilité."),
]

ELECTRICITE: Glossary = [
    # Tableau et protections
    ("tableau électrique / TGBT / coffret", "armoire qui regroupe les protections de tous les circuits du logement."),
    ("disjoncteur de branchement / AGCP / disjoncteur EDF", "disjoncteur général à l'entrée du logement, souvent près du compteur."),
    ("disjoncteur divisionnaire", "protège un circuit (prises, éclairage, four…) contre les surcharges et courts-circuits."),
    ("différentiel / interrupteur différentiel / 30 mA", "coupe le courant en cas de fuite vers la terre, protège les personnes ; obligatoire en tête de chaque rangée."),
    ("type AC / type A / type F", "types de différentiel : AC usage général, A pour plaques de cuisson et lave-linge (et recharge de voiture), F pour congélateur ou appareils sensibles."),
    ("fusible / porte-fusible", "ancienne protection à remplacer par des disjoncteurs en cas de rénovation."),
    ("rangée / module", "ligne du tableau ; un module est la largeur standard d'un appareil."),
    ("parafoudre", "protège les appareils contre les surtensions dues à la foudre."),
    ("contacteur jour/nuit / heures creuses", "pilote le chauffe-eau aux heures creuses."),
    ("délesteur", "coupe temporairement le chauffage pour éviter que le disjoncteur saute."),
    ("GTL / gaine technique logement", "emplacement normalisé qui regroupe tableau, compteur et coffret de communication."),
    ("coffret de communication / tableau de communication", "regroupe box internet, prises RJ45 et télévision."),
    # Normes et contrôles
    ("NF C 15-100", "norme française des installations électriques des logements : nombre de prises, protections, salle de bain…"),
    ("mise en conformité / mise aux normes", "travaux pour rendre une installation sûre et conforme, sans forcément tout refaire."),
    ("mise en sécurité", "travaux minimaux de sécurité (terre, différentiel, suppression des dangers)."),
    ("rénovation totale / réfection complète", "on refait toute l'installation : tableau, câbles, prises et points lumineux."),
    ("Consuel / attestation de conformité", "contrôle obligatoire pour une installation neuve ou entièrement refaite avant mise en service."),
    ("diagnostic électrique", "état de l'installation obligatoire à la vente ou location si elle a plus de 15 ans."),
    ("volumes de salle de bain / volume 0, 1, 2", "zones autour de la baignoire ou douche où les appareils électriques sont limités."),
    # Terre
    ("prise de terre / piquet de terre", "électrode enfoncée dans le sol qui évacue les fuites de courant."),
    ("mise à la terre / fil de terre / vert-jaune", "raccordement des prises et appareils à la terre."),
    ("liaison équipotentielle", "relie les éléments métalliques (canalisations, baignoire) à la terre, surtout en salle de bain."),
    # Câblage
    ("circuit", "ensemble de prises ou de lumières protégées par le même disjoncteur."),
    ("circuit spécialisé", "circuit dédié à un gros appareil : four, plaque, lave-linge, lave-vaisselle, chauffe-eau."),
    ("section de câble / 1,5 mm² / 2,5 mm² / 6 mm²", "épaisseur des fils : 1,5 pour l'éclairage, 2,5 pour les prises, 6 pour la plaque de cuisson."),
    ("gaine / ICTA", "tube souple dans lequel passent les fils (ICTA = gaine encastrable)."),
    ("goulotte / moulure", "conduit en plastique fixé au mur, pour une installation apparente sans saignée."),
    ("encastré / apparent", "fils cachés dans les murs ou visibles en goulotte."),
    ("saignée", "rainure creusée dans le mur pour encastrer les gaines (plâtre à reprendre ensuite)."),
    ("boîte de dérivation / boîte d'encastrement", "boîtier de raccordement des fils / boîtier dans le mur qui reçoit une prise ou un interrupteur."),
    ("tirer un câble / passer des fils", "faire passer les câbles dans les gaines."),
    # Appareillage et éclairage
    ("point lumineux / point de centre / DCL", "sortie de câble au plafond ou au mur pour un luminaire ; DCL = douille et fiche normalisées."),
    ("applique", "luminaire fixé au mur."),
    ("spot encastré / downlight", "petite lampe intégrée au plafond (souvent dans un faux plafond)."),
    ("prise / PC / prise 16 A / prise 32 A", "prise de courant ; 16 A standard, 32 A pour la plaque de cuisson."),
    ("interrupteur simple / double", "commande un ou deux éclairages."),
    ("va-et-vient", "allumer une même lumière depuis deux endroits."),
    ("télérupteur / bouton poussoir", "allumer une même lumière depuis trois endroits ou plus."),
    ("variateur", "règle l'intensité lumineuse."),
    ("détecteur de mouvement / de présence", "allume automatiquement l'éclairage."),
    ("prise RJ45 / prise réseau", "prise internet filaire."),
    ("prise TV / coaxiale", "prise d'antenne télévision."),
    ("domotique / connecté", "pilotage à distance (volets, lumière, chauffage) par application ou box."),
    # Raccordement et équipements
    ("compteur / Linky", "compteur du gestionnaire de réseau (Enedis) ; Linky est le compteur communicant."),
    ("puissance souscrite / kVA", "puissance de l'abonnement (6, 9, 12 kVA…)."),
    ("monophasé / triphasé", "type d'alimentation ; le triphasé sert aux grosses puissances."),
    ("raccordement / branchement", "liaison au réseau public, réalisée avec Enedis."),
    ("chauffage électrique / radiateur / convecteur / inertie", "radiateurs électriques ; « grille-pain » = ancien convecteur, inertie = chaleur plus douce."),
    ("fil pilote", "fil qui permet de programmer les radiateurs électriques."),
    ("chauffe-eau / cumulus / ballon", "réservoir d'eau chaude électrique."),
    ("VMC / simple flux / double flux", "ventilation mécanique du logement, avec son alimentation électrique dédiée."),
    ("borne de recharge / IRVE / wallbox", "recharge de voiture électrique ; l'installateur doit être qualifié IRVE."),
    ("éclairage extérieur / prise extérieure / IP44", "équipement étanche pour l'extérieur (IP = indice de protection)."),
    ("interphone / visiophone / portier", "appel et ouverture à distance de la porte ou du portail."),
    ("alarme / vidéosurveillance", "système de sécurité du logement."),
    ("panne / ça disjoncte / plus de courant", "dépannage : demande ce qui ne fonctionne plus (une pièce, tout le logement) avant de chiffrer."),
]

PLOMBERIE: Glossary = [
    # Réseaux
    ("arrivée d'eau / alimentation", "tuyau qui amène l'eau froide ou chaude à un appareil."),
    ("évacuation / vidange / eaux usées (EU) / eaux vannes (EV)", "tuyaux qui emportent l'eau sale ; EV = WC, EU = le reste (évier, douche)."),
    ("cuivre / PER / multicouche", "matériaux de tuyaux : cuivre (soudé), PER (souple, gaine bleue ou rouge), multicouche (souple et rigide à la fois)."),
    ("PVC (évacuation) / diamètre 32, 40, 100", "tuyaux gris d'évacuation ; 32-40 mm pour lavabo et douche, 100 mm pour les WC."),
    ("plomb", "anciennes canalisations à remplacer (risque pour la santé)."),
    ("nourrice / collecteur", "boîtier qui répartit l'eau vers plusieurs appareils."),
    ("vanne d'arrêt / robinet d'arrêt / robinet général", "coupe l'eau d'un appareil ou de tout le logement."),
    ("réducteur de pression", "baisse la pression de l'eau trop forte à l'arrivée."),
    ("clapet anti-retour", "empêche l'eau de refluer dans le réseau."),
    ("siphon", "coude sous un évier ou lavabo qui garde de l'eau et bloque les odeurs."),
    ("pente d'évacuation", "inclinaison nécessaire pour que l'eau s'écoule (environ 1 à 3 cm par mètre)."),
    ("sanibroyeur / broyeur", "pompe qui broie et évacue les eaux d'un WC ou d'une douche loin de l'évacuation."),
    ("fosse septique / tout-à-l'égout", "assainissement individuel / raccordement au réseau public."),
    # Pannes
    ("fuite / goutte-à-goutte", "écoulement anormal ; demande où (robinet, sous l'évier, plafond, compteur)."),
    ("dégât des eaux", "sinistre causé par une fuite ; l'assurance peut intervenir (constat amiable)."),
    ("recherche de fuite", "localisation d'une fuite invisible (caméra thermique, gaz traceur)."),
    ("débouchage / canalisation bouchée", "évacuation qui ne s'écoule plus ; furet, pompe ou hydrocurage."),
    ("chasse d'eau qui coule / mécanisme", "réservoir du WC qui fuit ; souvent le mécanisme ou le joint à changer."),
    ("coup de bélier", "bruit sec dans les tuyaux quand on ferme un robinet."),
    ("calcaire / adoucisseur", "dépôts dus à l'eau dure / appareil qui les réduit."),
    # Sanitaires
    ("WC suspendu / bâti-support", "cuvette fixée au mur, réservoir caché dans un bâti."),
    ("WC à poser", "cuvette classique posée au sol."),
    ("douche à l'italienne / receveur extra-plat", "douche de plain-pied sans marche / bac de douche très bas."),
    ("paroi de douche / pare-baignoire", "vitre qui ferme la douche ou la baignoire."),
    ("mitigeur / mélangeur / thermostatique", "robinet à une manette / à deux robinets / qui garde la température choisie."),
    ("colonne de douche", "ensemble douche de tête et douchette sur une barre."),
    ("vasque / lavabo / meuble vasque", "cuvette de salle de bain, posée ou encastrée dans un meuble."),
    ("remplacement baignoire par douche", "travaux fréquents (accessibilité) : dépose, receveur, paroi, faïence à reprendre."),
    ("PMR / accessibilité", "aménagement pour personne à mobilité réduite (douche de plain-pied, barres d'appui)."),
    # Eau chaude et chauffage
    ("chauffe-eau / cumulus / ballon", "réservoir d'eau chaude, électrique en général ; capacité en litres (100, 200…)."),
    ("chauffe-eau thermodynamique", "chauffe-eau avec pompe à chaleur, plus économe."),
    ("groupe de sécurité", "pièce obligatoire sur un chauffe-eau, évite la surpression."),
    ("chaudière gaz / fioul / à condensation", "produit chauffage et souvent eau chaude ; la condensation consomme moins."),
    ("chaudière murale / au sol", "petite chaudière fixée au mur / grosse chaudière posée au sol."),
    ("entretien annuel de chaudière", "obligatoire chaque année."),
    ("pompe à chaleur / PAC air-eau / air-air", "chauffage qui puise les calories dans l'air ; air-eau alimente des radiateurs, air-air souffle de l'air (clim réversible)."),
    ("plancher chauffant", "chauffage par tuyaux d'eau chaude dans la dalle."),
    ("radiateur à eau / fonte / acier", "émetteur de chaleur relié à la chaudière ou la PAC."),
    ("robinet thermostatique", "robinet de radiateur qui règle la température de la pièce."),
    ("désembouage / purge", "nettoyage du circuit de chauffage / évacuation de l'air des radiateurs."),
    ("circulateur", "pompe qui fait circuler l'eau du chauffage."),
    ("vase d'expansion", "réservoir qui absorbe la dilatation de l'eau du chauffage."),
    ("cuisine / raccordement évier, lave-vaisselle, lave-linge", "arrivées et évacuations à prévoir pour chaque appareil."),
    ("gaz / raccordement gaz / flexible gaz", "toute intervention gaz exige un professionnel qualifié (PG)."),
]

PEINTURE: Glossary = [
    # Supports et préparation
    ("support", "surface à peindre : plâtre, placo, béton, bois, ancien papier peint…"),
    ("placo / plaque de plâtre / BA13", "cloison en plaques de plâtre ; BA13 = plaque standard de 13 mm."),
    ("préparation / travaux préparatoires", "tout ce qui se fait avant la peinture : lessivage, rebouchage, ponçage, sous-couche ; c'est souvent la plus grosse part du travail."),
    ("lessivage", "nettoyage des murs avant peinture (graisse, fumée)."),
    ("rebouchage", "remplissage des trous et fissures à l'enduit."),
    ("ratissage / enduit de lissage", "enduit passé sur tout le mur pour le rendre parfaitement lisse."),
    ("ponçage", "rendre la surface lisse avant la peinture."),
    ("décollage de papier peint", "retirer l'ancien papier avant de peindre (décolleuse vapeur)."),
    ("sous-couche / impression / primaire", "première couche qui fixe la peinture et uniformise le support."),
    ("fissure / microfissure / bande calicot", "fente dans le mur ; la bande calicot renforce les joints et fissures."),
    ("salpêtre / humidité / moisissure", "taches blanches ou noires dues à l'humidité ; à traiter avant de peindre."),
    ("protection / bâchage", "protéger sols et meubles avant les travaux."),
    # Peinture
    ("mat / velours / satiné / brillant", "finitions : mat cache les défauts, velours entre les deux, satiné se lessive (cuisine, salle de bain), brillant pour boiseries."),
    ("acrylique / à l'eau / glycéro", "peinture à l'eau (peu d'odeur, la plus courante) / à l'huile (résistante, plus rare aujourd'hui)."),
    ("deux couches", "nombre standard de couches pour un bon rendu."),
    ("peinture plafond", "peinture mate spéciale, souvent blanche ; se chiffre à part des murs."),
    ("boiseries / huisseries / plinthes", "portes, encadrements et plinthes en bois à peindre (laque)."),
    ("laque", "peinture tendue et résistante pour les boiseries."),
    ("teinte / RAL / nuancier", "couleur choisie ; RAL est un code couleur standard."),
    ("peinture anti-humidité / anti-moisissure", "peinture spéciale pièces humides."),
    ("surface à peindre / m² de mur", "pour une pièce : surface au sol × 2,5 à 3 donne environ la surface des murs ; le prospect peut aussi donner la surface au sol."),
    ("hauteur sous plafond", "hauteur des murs (2,50 m en standard) ; au-delà, échafaudage possible."),
    # Revêtements
    ("papier peint / intissé / vinyle", "revêtements muraux ; l'intissé se pose et se retire facilement."),
    ("toile de verre", "revêtement à peindre qui masque les petits défauts."),
    ("faïence / carrelage mural / crédence", "carreaux aux murs (cuisine, salle de bain) ; crédence = au-dessus du plan de travail."),
    ("carrelage / grès cérame / joints", "revêtement de sol en carreaux ; le grès cérame est le plus courant."),
    ("ragréage", "enduit qui rend un sol plat avant un nouveau revêtement."),
    ("parquet massif / contrecollé / stratifié", "massif = bois plein ; contrecollé = couche de bois noble ; stratifié = imitation bois."),
    ("pose flottante / collée / clouée", "modes de pose d'un parquet ou d'un sol."),
    ("vinyle / LVT / sol PVC / lino", "revêtements souples, résistants à l'eau."),
    ("moquette", "revêtement textile."),
    ("plinthes", "bandes en bas des murs, à poser avec un nouveau sol."),
    ("béton ciré / résine", "enduits décoratifs sans joint, sol ou mur."),
    # Extérieur
    ("façade / ravalement", "remise en état et peinture des murs extérieurs ; obligatoire dans certaines communes."),
    ("crépi / enduit de façade", "revêtement extérieur des murs."),
    ("hydrofuge", "traitement qui empêche l'eau de pénétrer (façade, toiture)."),
    ("démoussage", "nettoyage des mousses (toiture, façade, terrasse)."),
    ("échafaudage / nacelle", "matériel pour travailler en hauteur ; peut nécessiter une autorisation de voirie."),
    ("volets / portail / ferronnerie", "éléments extérieurs à repeindre (bois ou métal)."),
    ("lasure / vernis / saturateur", "protection du bois : lasure laisse voir le bois, vernis le fait briller, saturateur nourrit (terrasse)."),
    ("antirouille", "sous-couche pour le métal."),
    ("plomb dans la peinture / CREP / amiante", "risques dans les logements anciens (avant 1949 pour le plomb, 1997 pour l'amiante) ; l'équipe vérifiera."),
]

SERRURERIE: Glossary = [
    # Dépannage
    ("porte claquée", "porte fermée sans être verrouillée, clés à l'intérieur : ouverture souvent sans casse."),
    ("porte fermée à clé / verrouillée", "ouverture plus difficile, peut demander de changer le cylindre."),
    ("clé perdue / volée", "souvent remplacement du cylindre par sécurité."),
    ("clé cassée dans la serrure", "extraction de la clé, parfois remplacement du cylindre."),
    ("ouverture de porte", "intervention pour ouvrir une porte bloquée ; demande si elle est claquée ou fermée à clé."),
    ("effraction / cambriolage", "porte forcée : mise en sécurité, réparation, dépôt de plainte pour l'assurance."),
    ("mise en sécurité / fermeture provisoire", "condamner provisoirement une porte ou fenêtre fracturée."),
    ("dépannage en urgence / de nuit / week-end", "intervention hors horaires ; les conditions sont fixées par l'entreprise, ne promets aucun délai."),
    # Serrures
    ("serrure / serrure en applique / encastrée (à larder)", "mécanisme de fermeture ; en applique = posée sur la porte, à larder = dans l'épaisseur."),
    ("serrure multipoints / 3 points / 5 points", "verrouille la porte en plusieurs endroits (haut, bas, côté) : plus sûr."),
    ("cylindre / barillet / canon", "partie où l'on met la clé ; on peut le changer sans changer toute la serrure."),
    ("cylindre européen / profil européen", "forme standard de cylindre ; mesure les deux côtés (ex. 30 x 40 mm)."),
    ("cylindre de sécurité / A2P / brevet", "cylindre résistant à l'effraction ; clés protégées, reproductibles uniquement avec une carte."),
    ("A2P 1, 2, 3 étoiles", "certification de résistance à l'effraction (3 étoiles = la plus haute) ; souvent demandée par les assurances."),
    ("verrou / verrou haute sûreté", "serrure supplémentaire."),
    ("gâche / gâche électrique", "pièce du cadre où entre le pêne ; électrique = s'ouvre à distance (interphone)."),
    ("pêne / pêne dormant / demi-tour", "pièce qui sort de la serrure ; dormant = actionné par la clé, demi-tour = par la poignée."),
    ("béquille / poignée / bouton", "ce que l'on tourne pour ouvrir."),
    ("cornière anti-pince", "barre métallique qui empêche de forcer la porte au pied-de-biche."),
    ("blindage de porte", "renfort d'une porte existante par une tôle et une serrure multipoints."),
    ("porte blindée", "porte complète renforcée, avec cadre, vendue avec une certification A2P BP1 à BP3."),
    ("judas / entrebâilleur / ferme-porte", "œilleton / chaîne qui limite l'ouverture / bras qui referme la porte seul."),
    ("serrure connectée / électronique / à code", "s'ouvre avec un téléphone, un badge ou un code."),
    ("boîte aux lettres", "remplacement de serrure de boîte aux lettres (souvent cylindre standard)."),
    # Autres
    ("porte de garage / portail", "serrure ou motorisation de portail et porte de garage."),
    ("rideau métallique", "fermeture de commerce ; déblocage, motorisation, réparation."),
    ("contrôle d'accès / digicode / interphone", "systèmes d'ouverture d'immeuble ou de local."),
    ("coffre-fort", "ouverture ou installation."),
    ("double de clé / reproduction", "copie de clé ; clé brevetée = carte de propriété nécessaire."),
    ("organigramme", "ensemble de serrures avec des clés qui ouvrent certaines portes seulement (entreprises)."),
    ("dimensions de porte / sens d'ouverture", "utile pour remplacer une serrure ou une porte."),
]

RENO: Glossary = [
    # Isolation
    ("isolation / isolant", "matériau qui limite les pertes de chaleur : laine de verre, laine de roche, ouate de cellulose, fibre de bois, polystyrène, polyuréthane."),
    ("ITE / isolation par l'extérieur", "isolant posé sur la façade puis recouvert d'un enduit ou d'un bardage ; ne réduit pas la surface habitable."),
    ("ITI / isolation par l'intérieur", "isolant posé contre les murs intérieurs avec un doublage (placo)."),
    ("combles perdus / soufflage", "grenier non aménageable ; isolant soufflé en vrac sur le plancher. Quantité = surface au sol des combles."),
    ("combles aménagés / rampants", "grenier habitable ; isolation sous la pente du toit."),
    ("sarking", "isolation de toiture par l'extérieur, au-dessus des chevrons."),
    ("plancher bas / vide sanitaire / sous-sol", "isolation sous le sol du rez-de-chaussée, par le dessous."),
    ("résistance thermique / R", "performance d'un isolant (plus R est grand, mieux c'est) ; seuils exigés pour les aides."),
    ("épaisseur d'isolant", "en cm ; dépend du matériau et du R visé."),
    ("pare-vapeur / frein-vapeur", "membrane qui protège l'isolant de l'humidité intérieure."),
    ("pont thermique", "point faible où la chaleur s'échappe (jonctions mur-plancher, tour des fenêtres)."),
    ("bardage", "revêtement de façade (bois, composite) posé sur l'isolant."),
    # Chauffage et ventilation
    ("pompe à chaleur / PAC air-eau / air-air / géothermique", "chauffage qui puise les calories dans l'air ou le sol ; air-eau = radiateurs ou plancher, air-air = soufflage (clim réversible)."),
    ("chaudière à condensation / biomasse / granulés", "chaudières performantes ; biomasse = bois ou granulés."),
    ("poêle à bois / à granulés / insert", "appareil de chauffage d'appoint ou principal ; insert = dans une cheminée existante."),
    ("chauffe-eau thermodynamique / solaire (CESI)", "eau chaude produite par pompe à chaleur ou panneaux solaires."),
    ("système solaire combiné (SSC)", "panneaux solaires pour chauffage et eau chaude."),
    ("panneaux photovoltaïques / autoconsommation", "produisent de l'électricité, consommée sur place ou revendue."),
    ("VMC simple flux / hygroréglable / double flux", "ventilation du logement ; hygroréglable s'adapte à l'humidité, double flux récupère la chaleur de l'air sortant."),
    ("régulation / thermostat / programmation", "pilotage du chauffage pour consommer moins."),
    # Menuiseries
    ("remplacement des fenêtres / double vitrage", "geste d'isolation fréquent ; quantité = nombre de fenêtres."),
    ("porte d'entrée isolante", "porte avec bonne performance thermique."),
    # Diagnostics et aides
    ("DPE / étiquette énergie / passoire thermique", "diagnostic de performance énergétique, classes A à G ; F et G = passoires, location bientôt interdite."),
    ("audit énergétique", "étude détaillée avec scénarios de travaux ; obligatoire pour certaines aides et ventes."),
    ("rénovation d'ampleur / globale", "plusieurs travaux coordonnés pour gagner au moins deux classes DPE."),
    ("geste / mono-geste", "un seul type de travaux (ex. isoler les combles)."),
    ("MaPrimeRénov' / MPR", "aide de l'État à la rénovation énergétique, selon les revenus ; l'équipe vérifie l'éligibilité, ne promets jamais de montant."),
    ("CEE / prime énergie / coup de pouce", "aides financées par les fournisseurs d'énergie."),
    ("éco-PTZ", "prêt à taux zéro pour travaux de rénovation énergétique."),
    ("TVA 5,5 %", "taux réduit pour les travaux d'amélioration énergétique dans un logement de plus de 2 ans."),
    ("RGE", "label « Reconnu garant de l'environnement », obligatoire pour que le client touche les aides."),
    ("Mon Accompagnateur Rénov'", "accompagnateur obligatoire pour une rénovation d'ampleur avec MaPrimeRénov'."),
    ("revenus très modestes / modestes / intermédiaires / supérieurs", "catégories de revenus (couleurs bleu, jaune, violet, rose) qui fixent le niveau d'aide."),
    ("année de construction / logement de plus de 15 ans", "conditionne l'accès aux aides et le taux de TVA."),
    ("surface habitable / chauffée", "surface utile pour dimensionner l'isolation et le chauffage."),
    ("énergie actuelle (fioul, gaz, électrique, bois)", "mode de chauffage existant : à demander pour un projet de chauffage."),
]

GLOSSARIES: dict[str, Glossary] = {
    "reno": RENO,
    "plomberie": PLOMBERIE,
    "electricite": ELECTRICITE,
    "menuiserie": MENUISERIE,
    "peinture": PEINTURE,
    "serrurerie": SERRURERIE,
}

TITLES: dict[str, str] = {
    "reno": "Rénovation énergétique",
    "plomberie": "Plomberie, sanitaires, chauffage",
    "electricite": "Électricité",
    "menuiserie": "Menuiserie, fenêtres, portes, fermetures",
    "peinture": "Peinture, revêtements, façade",
    "serrurerie": "Serrurerie, dépannage",
}


# Lexique des métiers de l'entreprise, au format du prompt ; vide si aucun lexique.
def glossary_for(metiers: list[str]) -> str:
    sections = []
    for metier in dict.fromkeys(metiers):
        entries = GLOSSARIES.get(metier)
        if not entries:
            continue
        lines = "\n".join(f"- {term} : {definition}" for term, definition in entries)
        sections.append(f"{TITLES[metier]} :\n{lines}")
    return "\n\n".join(sections)
