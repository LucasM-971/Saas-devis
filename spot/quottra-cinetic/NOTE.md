# Le même chantier, du message au règlement

L’idée est de rendre la ressaisie visible dès le début, puis de montrer qu’on peut garder les mêmes données d’un document à l’autre. La quantité est tirée du message du client. L’artisan voit son tarif appliqué puis choisit d’envoyer le devis. Le client donne son accord. Les lignes restent lisibles au passage en facture. Le montant rejoint le suivi de paiement et les trois filets rejoignent le signe de Quottra.

Le storyboard fourni par Lucas a guidé le dessin de l’interface et la palette. Le motif de la marque reprend les proportions du tracé dans Landing.tsx. Le chantier, Camille Martin, la carte de Lyon, la signature et les montants sont des exemples publicitaires. La carte ne représente pas un tracé géographique exact. Le téléphone illustre le bon pour accord des maquettes 10 et 11. Le projet local confirme la gestion d’un devis accepté, sans permettre de confirmer une fonction de signature manuscrite intégrée. Le film ne constitue pas un enregistrement de l’application.

La direction et les raccords s’appuient sur Cinetic Studio. Le lecteur, les courbes et les contrôles d’images utilisent Motionmaxxing. Le montage est silencieux à la demande de Lucas.

La première analyse Cinetic du montage de travail indiquait un passage calme entre 9,8 et 10,9 secondes. Le cadrage a été repris pour suivre la signature puis rendre l’acceptation visible. Le second essai laissait le carton de fin immobile 1,53 seconde. L’arrivée de l’adresse a été décalée dans le master.

Le contrôle visuel de Motionmaxxing a été lancé avec une copie locale de look.py. Seule l’incrustation des temps sur les planches de contrôle a été désactivée, car le FFmpeg installé ne fournit pas drawtext. Le calcul des mesures est inchangé.

## Contrôles sur le fichier livré

| Mesure | Résultat |
|---|---|
| G0 | PASS, 20,00 s, 1 200 images, 2560 × 1440, H.264, sans audio |
| G1 | Revue visuelle des gros plans. Les chiffres, le geste et le bouton restent prioritaires. Le chat devient secondaire lorsque la carte prend le relais |
| G2 | PASS, aucune série de plus de 3 images plates |
| G3 | PASS, fin stable de 1,23 s, plan final de 2,80 s soit 14 % |
| G4 | Revue visuelle. La sélection puis le montant guident la lecture, les lignes du devis restent devant les deux feuilles au changement |
| G5 | PASS sur 30 échantillons de lint.mjs. Le script ne lit pas le texte du Canvas, contrôlé séparément sur les planches |
| Lecture | Motion.selfTest, 18 échantillons et 0 différence. 1 200 horodatages à 60 i/s sans intervalle irrégulier. Balises BT.709 |
| Rythme | Cinetic mesure une médiane de 9,7 % de surface modifiée, 57,0 % des comparaisons au-dessus ou à 8 %. Motionmaxxing mesure une variation moyenne de luminance de 2,9/255 |

Les plages les plus calmes concernent le calcul et le paiement. Elles permettent de distinguer 2 000 € HT et 2 110 € TTC. Les contrôles portent sur le décodage, les images échantillonnées et les raccords consécutifs. Pour une campagne, le premier élément à confirmer serait le mode exact d’acceptation du devis dans la version déployée.

## Lecture des douze vignettes du master

1. La sélection de 80 m² ressort parmi les lignes répétées.
2. La question de l’assistant découle du message sur les combles.
3. La surface quitte la conversation pendant que Lyon est validée.
4. La multiplication se termine sur le montant hors taxes.
5. Le devis de Camille Martin présente le bouton d’envoi.
6. Le même numéro se retrouve sur le téléphone.
7. Le paraphe reste visible pendant le changement d’état du bouton.
8. Le pointeur est sur la commande de facturation.
9. Les coches confirment la reprise des lignes et du total.
10. Le montant reste fixe tandis que le statut de règlement glisse.
11. Les trois traits ont rejoint l’icône et le nom commence à apparaître.
12. La marque, l’essai de 14 jours et l’adresse se stabilisent ensemble.

