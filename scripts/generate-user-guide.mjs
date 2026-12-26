import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  PageBreak,
  PageNumber,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "../artifacts/api-server/node_modules/docx/dist/index.mjs";

const scriptDir = fileURLToPath(new URL(".", import.meta.url));
const outputDir = resolve(scriptDir, "../generated-artifacts");
const docxPath = resolve(outputDir, "guide-utilisateur-suivi-des-conventions.docx");

const navy = "183454";
const blue = "285F8F";
const orange = "C76D22";
const gray = "586574";

const sections = [
  {
    title: "1. Accéder à l’application et gérer votre mot de passe",
    intro: "L’application est réservée aux comptes créés par l’administrateur. Après connexion, vous arrivez directement sur le Tableau de bord de votre périmètre ; les directeurs et le Directeur Général des Services arrivent sur la page « Overview ».",
    blocks: [
      { type: "steps", items: [
        "Ouvrez l’adresse de l’application dans votre navigateur.",
        "Saisissez votre nom d’utilisateur et votre mot de passe, puis cliquez sur « Se connecter ».",
        "Pour quitter votre compte, ouvrez le menu latéral et cliquez sur « Se déconnecter ».",
      ] },
      { type: "image", file: "ecran-connexion.jpg", width: 540, height: 375, caption: "Écran de connexion — utilisez l’identifiant et le mot de passe communiqués par votre administrateur." },
      { type: "heading", text: "Changer votre mot de passe" },
      { type: "steps", items: [
        "En bas du menu latéral (sur ordinateur comme sur téléphone), cliquez sur « Changer le mot de passe ».",
        "Saisissez votre mot de passe actuel, puis indiquez et confirmez le nouveau mot de passe.",
        "Cliquez sur « Enregistrer » et attendez le message de confirmation.",
      ] },
      { type: "bullets", items: [
        "Règles de sécurité : 8 caractères minimum, avec au moins une majuscule, une minuscule et un chiffre ou caractère spécial. Le nouveau mot de passe doit être différent de l’actuel et de votre identifiant.",
        "Sécurité des sessions : la session utilisée pour faire le changement reste active, tandis que vos autres sessions ouvertes (autre navigateur ou autre appareil) sont automatiquement déconnectées.",
        "Mot de passe oublié : contactez l’administrateur de l’application afin qu’il réinitialise votre mot de passe.",
      ] },
      { type: "callout", title: "Sur téléphone ou tablette", text: "Le bouton de menu en haut à gauche ouvre la navigation latérale (y compris « Changer le mot de passe » et « Se déconnecter »). La cloche de notifications reste accessible dans la barre supérieure." },
      { type: "callout", title: "Session expirée", text: "Une session reste valide 24 heures. Si l’application vous demande de vous reconnecter, saisissez à nouveau vos identifiants." },
    ],
  },
  {
    title: "2. Votre périmètre et vos droits",
    intro: "Ce guide s’adresse en priorité aux chefs de service et chefs de division, principaux utilisateurs quotidiens de l’application. Les conventions visibles et modifiables dépendent du rôle et du rattachement associés à votre compte.",
    blocks: [
      { type: "table", headers: ["Profil", "Consultation", "Saisie et suivi"], rows: [
        ["Chef de service", "Conventions rattachées à votre service (y compris pour les services rattachés directement à la DGS comme Coopération ou Juridique).", "Création, modification, suivi financier, versements, avancement physique et documents dans votre service. Les rappels d’échéance vous sont destinés."],
        ["Chef de division", "Conventions de votre division et de l’ensemble de ses services.", "Création et modification dans votre division. Un filtre « Service » permet d’isoler les conventions d’un service précis."],
        ["Directeur / DGS", "Consultation globale, vue territoriale « Overview » et export Excel.", "Lecture seule : aucune création ni modification de fiche."],
      ] },
      { type: "paragraph", text: "Le périmètre est toujours appliqué automatiquement par l’application, même si vous ouvrez un lien direct. Si une convention attendue n’apparaît pas, commencez par vérifier vos filtres actifs ; si elle reste absente, demandez à l’administrateur de vérifier le rattachement de votre compte ou de la fiche." },
    ],
  },
  {
    title: "3. Se repérer dans l’application",
    intro: "Le menu latéral et la barre supérieure regroupent tous les outils nécessaires au suivi quotidien de votre service ou de votre division.",
    blocks: [
      { type: "table", headers: ["Élément", "À quoi il sert"], rows: [
        ["Tableau de bord", "Page d’accueil après connexion (hors directeurs et DGS) : synthèse par étape et par période, compteurs des comités de suivi, priorités d’action et agenda « Save the date »."],
        ["Toutes les conventions", "Rechercher, filtrer, trier, ouvrir une fiche, télécharger une fiche technique Word ou exporter une sélection en Excel."],
        ["Nouvelle convention", "Créer une nouvelle fiche de convention dans votre périmètre."],
        ["Cloche Notifications", "Consulter les créations, modifications importantes, corrections regroupées et rappels d’échéance."],
        ["Assistant IA", "Bouton flottant en bas à droite (sur le Tableau de bord et la liste) pour interroger rapidement les indicateurs de votre périmètre."],
        ["Zone de compte (bas du menu)", "Afficher votre identifiant et votre rôle, changer votre mot de passe ou vous déconnecter."],
      ] },
      { type: "callout", title: "À noter", text: "L’écran « Overview » (carte territoriale régionale) est réservé aux directeurs, au Directeur Général des Services et aux administrateurs ; il n’apparaît pas dans le menu des chefs de service et chefs de division." },
    ],
  },
  {
    title: "4. Comprendre le tableau de bord",
    intro: "Le Tableau de bord affiche uniquement les chiffres et les échéances de votre périmètre. Les montants sont affichés en MAD avec deux chiffres après la virgule.",
    blocks: [
      { type: "heading", text: "Synthèse des conventions" },
      { type: "bullets", items: [
        "Sélecteur de période : basculez entre « Toutes », « Avant 2021 » et « 2021–2026 » en haut à droite du bloc.",
        "Bandeau global : affiche le Nombre total, le Budget global, la Contribution Région et le pourcentage du budget financé par la Région pour l’ensemble des trois étapes principales.",
        "Trois cartes par étape : « Visées », « En cours de visa » et « En cours de signature », chacune indiquant le nombre de conventions, le budget alloué, la contribution de la Région et sa part en pourcentage.",
        "Calcul des périodes : la période utilise la date de session pour les conventions « En cours de visa » et « En cours de signature », et la date de visa pour les conventions « Visées ».",
        "Accès rapide : cliquez sur un nombre (global ou par étape) pour ouvrir directement la liste « Toutes les conventions » filtrée sur cet ensemble et cette période.",
        "Autres statuts historiques : si des fiches portent un ancien statut non rattaché aux trois étapes principales, une ligne récapitulative s’affiche en bas du bloc.",
      ] },
      { type: "heading", text: "Comités de suivi : niveaux d’alerte" },
      { type: "table", headers: ["Libellé", "Signification pratique"], rows: [
        ["Hors échéance", "La date de prochaine échéance est dépassée."],
        ["À tenir entre 0 et 30 jours", "L’échéance arrive dans les 30 prochains jours."],
        ["À tenir entre 31 et 60 jours", "L’échéance arrive dans 31 à 60 jours."],
        ["Tenus", "La preuve disponible confirme que l’échéance précédente a été respectée. Une échéance éloignée ne suffit pas à elle seule."],
        ["Fréquence conditionnelle", "La fréquence est conditionnelle (ex. « selon besoin ») plutôt que périodique."],
        ["Échéance non renseignée", "Les dates saisies ne permettent pas de calculer une prochaine échéance."],
      ] },
      { type: "paragraph", text: "Les alertes sont recalculées chaque jour par rapport à la date courante. Cliquez sur n’importe quelle carte d’alerte pour afficher les conventions correspondantes. En dessous, « Priorités d’action » présente les échéances les plus urgentes à traiter, et « Save the date » affiche l’agenda des trois prochains mois." },
    ],
  },
  {
    title: "5. Rechercher et filtrer les conventions",
    intro: "Ouvrez « Toutes les conventions ». La liste affiche 25 conventions par page et reste automatiquement limitée à votre service ou votre division.",
    blocks: [
      { type: "image", file: "liste-conventions-actuelle.jpg", width: 540, height: 375, caption: "Capture de démonstration avec des données fictives. Selon votre rôle, le filtre Service et les actions affichées s’adaptent." },
      { type: "steps", items: [
        "Utilisez la barre de recherche pour trouver une convention par son intitulé (en arabe ou en français), son responsable, son porteur de projet ou sa maîtrise d’ouvrage.",
        "Affinez avec les filtres : Statut (ex. « En cours d’exécution », « En cours de visa », « En cours de signature », « Arrivée à terme », « Résiliée »), Service (pour les chefs de division), Objet et Partenaires (sélection multiple).",
        "Si vous arrivez depuis le Tableau de bord, un bandeau rappelle le filtre d’étape ou de période actif ; vous pouvez le retirer en un clic.",
        "Cliquez sur l’en-tête d’une colonne pour trier la liste ; un second clic inverse l’ordre.",
        "Cliquez sur l’icône « Effacer les filtres » pour revenir à l’ensemble de votre périmètre.",
        "Cliquez sur « Ouvrir » pour consulter ou modifier la fiche, ou sur « Fiche technique » pour télécharger son récapitulatif Word.",
      ] },
      { type: "callout", title: "Statut historique retiré des filtres", text: "L’ancien statut « Approuvée par le conseil » n’est plus proposé dans les filtres ni lors de la création. Les anciennes fiches qui le portent déjà le conservent en lecture tant qu’il n’est pas remplacé." },
    ],
  },
  {
    title: "6. Créer une convention",
    intro: "Les chefs de service et chefs de division peuvent créer des conventions dans leur périmètre.",
    blocks: [
      { type: "image", file: "formulaire-nouvelle-convention.jpg", width: 540, height: 375, caption: "Exemple de formulaire de création (données fictives). Les champs obligatoires sont signalés par un astérisque (*)." },
      { type: "steps", items: [
        "Cliquez sur « Nouvelle convention » dans le menu latéral (ou depuis la liste des conventions).",
        "Saisissez obligatoirement l’intitulé en arabe et l’intitulé en français.",
        "Vérifiez et complétez les champs obligatoires : Rattachement (Direction/Division), Responsable du projet et Session (date de session). Pour les chefs de service et chefs de division, les choix sont préremplis et limités à votre périmètre.",
        "Complétez les informations d’identification : Statut, Compétence, Type de la session, Date de visa, Objet, Initiateur et Secteur (liste avec recherche).",
        "Sélectionnez la ou les préfectures/provinces, puis la ou les communes concernées. La liste des communes s’adapte automatiquement aux préfectures/provinces choisies (un bouton permet aussi de tout sélectionner).",
        "Renseignez le Budget & Maîtrise d’ouvrage : enveloppe budgétaire, contribution de la Région, nature des fonds, partenaires, porteur du projet et maîtrise d’ouvrage.",
        "Dans « Comité & Échéances », indiquez la fréquence, la date du dernier comité et la prochaine échéance (calculée automatiquement lorsque les données le permettent, sinon saisissable manuellement).",
        "Ajoutez éventuellement les documents initiaux, puis cliquez sur « Créer la convention ».",
      ] },
      { type: "callout", title: "Avant de valider", text: "Vérifiez bien le rattachement et le service responsable : ils déterminent qui peut voir la fiche et qui reçoit les notifications. La contribution de la Région ne peut pas dépasser l’enveloppe budgétaire." },
    ],
  },
  {
    title: "7. Consulter et modifier une fiche",
    intro: "Depuis la liste, ouvrez la convention pour consulter ou mettre à jour ses informations, organisées en sept blocs thématiques.",
    blocks: [
      { type: "image", file: "fiche-convention-actuelle.jpg", width: 540, height: 375, caption: "Exemple de fiche convention (données fictives)." },
      { type: "table", headers: ["Bloc", "Informations principales"], rows: [
        ["Identification", "Intitulés (arabe et français), statut, rattachement, responsable du projet, type et date de session, date de visa, compétence, objet, initiateur, secteur, préfectures/provinces et communes."],
        ["Budget & Maîtrise d’Ouvrage", "Enveloppe et contribution de la Région en MAD, nature des fonds, partenaires, porteur du projet et maîtrise d’ouvrage."],
        ["Comité de Suivi", "Prochaine échéance, notes, dernier comité, fréquence, décision (dont « A clôturer »), présidence et membres."],
        ["Documents & commentaires", "Convention, avenants, procès-verbaux (PV) des comités et commentaires libres."],
        ["Montage financier", "Contribution prévue par partenaire et par année."],
        ["Situation des versements", "Tranches réellement versées par partenaire et par année, avec montant et date facultative."],
        ["Avancement physique", "Historique des constats datés et taux d’avancement pour les projets de type Infrastructure ou Prestations."],
      ] },
      { type: "steps", items: [
        "Modifiez les champs souhaités ; les montants se mettent en forme automatiquement par milliers.",
        "Relisez les dates et les montants, puis cliquez sur « Enregistrer ».",
        "Attendez le message confirmant l’enregistrement avant de quitter la fiche.",
      ] },
      { type: "callout", title: "Ancienne fiche sans date de session", text: "La date de session est exigée à l’enregistrement. Si une fiche historique n’en possède pas encore, complétez-la avant d’enregistrer vos modifications." },
      { type: "callout", title: "Conflit de modification", text: "Si un collègue a modifié la fiche pendant que vous la consultiez, l’application vous demande de l’actualiser afin d’éviter d’écraser ses changements. Rechargez la page, vérifiez les valeurs récentes, puis enregistrez à nouveau." },
    ],
  },
  {
    title: "8. Saisir le montage financier, les versements et l’avancement physique",
    intro: "Pour renseigner les tableaux financiers, commencez par enregistrer les partenaires concernés dans le bloc Budget & Maîtrise d’ouvrage.",
    blocks: [
      { type: "image", file: "montage-financier-actuel.jpg", width: 540, height: 375, caption: "Exemple des blocs Montage financier et Situation des versements (données fictives)." },
      { type: "steps", items: [
        "Dans « Montage financier », ajoutez les années utiles puis saisissez, pour chaque partenaire, sa contribution annuelle prévue.",
        "Dans « Situation des versements », choisissez le partenaire et l’année, puis ajoutez une ou plusieurs tranches réellement versées.",
        "Indiquez le montant de chaque tranche. La date de versement est facultative et peut différer de l’année de la ligne.",
        "Si l’objet de la convention est « Infrastructure » ou « Prestations », utilisez le bloc « Avancement physique » pour ajouter des constats datés avec le taux estimé ; l’historique est conservé.",
        "Cliquez sur « Enregistrer » pour sauvegarder vos saisies.",
      ] },
      { type: "bullets", items: [
        "Taux de versement : pour chaque partenaire, le taux est rapporté à sa contribution annuelle prévue ; pour la Région, il est rapporté à sa contribution totale à la convention.",
        "Si un partenaire n’apparaît pas dans la liste déroulante, ajoutez-le d’abord dans « Partenaires » et enregistrez la fiche.",
      ] },
    ],
  },
  {
    title: "9. Gérer les documents",
    intro: "La fiche conserve l’historique des pièces ajoutées. Les fichiers acceptés sont les documents PDF et Word (.doc, .docx) jusqu’à 10 Mo.",
    blocks: [
      { type: "bullets", items: [
        "Ajoutez la convention ou un avenant dans la zone correspondante ; la numérotation des avenants est gérée automatiquement.",
        "Ajoutez les procès-verbaux dans « PV des comités » ; la date associée à chaque PV est facultative.",
        "Attendez la fin du téléversement, puis cliquez sur « Enregistrer » pour rattacher le document à la fiche.",
        "Utilisez « Télécharger » pour récupérer une pièce déjà enregistrée.",
        "« Retirer ce fichier » détache la pièce de la fiche après enregistrement, sans supprimer le fichier physique du stockage.",
        "« Fiche technique » génère et télécharge un document Word récapitulatif de la convention.",
      ] },
      { type: "callout", title: "Vérification des fichiers", text: "Chaque fichier déposé est vérifié (format, taille et structure). Si un fichier est refusé, contrôlez qu’il s’agit bien d’un PDF ou d’un document Word valide de 10 Mo maximum." },
    ],
  },
  {
    title: "10. Exporter les conventions en Excel (à la carte)",
    intro: "Vous pouvez exporter les conventions filtrées au format Excel (.xlsx) en choisissant précisément les colonnes dont vous avez besoin.",
    blocks: [
      { type: "steps", items: [
        "Dans « Toutes les conventions », appliquez d’abord vos critères de recherche et vos filtres.",
        "Cliquez sur le bouton « Exporter » en haut à droite de la liste.",
        "Dans la fenêtre « Export Excel (.xlsx) », vérifiez le nombre total de conventions incluses (toutes pages confondues).",
        "Cochez les colonnes à inclure (ou utilisez « Tout cocher » / « Tout décocher » pour ajuster rapidement votre sélection).",
        "Cliquez sur « Télécharger » et attendez la fin de la génération du fichier.",
      ] },
      { type: "callout", title: "Périmètre et limites de l’export", text: "L’export respecte strictement votre périmètre et peut contenir jusqu’à 5 000 conventions par fichier. Si votre sélection dépasse cette limite, ajoutez des filtres avant de relancer l’export. Les pièces jointes (PV, convention et fiche technique) ne sont pas incluses dans le classeur Excel." },
    ],
  },
  {
    title: "11. Utiliser l’Assistant IA",
    intro: "Un assistant intégré vous aide à obtenir rapidement des chiffres ou des répartitions sur les conventions de votre périmètre, sans avoir à composer manuellement plusieurs filtres.",
    blocks: [
      { type: "steps", items: [
        "Depuis le Tableau de bord ou la liste « Toutes les conventions », cliquez sur le bouton « Assistant IA » en bas à droite de l’écran.",
        "Cliquez sur l’une des questions d’exemple proposées ou saisissez votre propre question en français (entre 3 et 450 caractères), puis envoyez-la.",
        "Consultez la réponse et, le cas échéant, le détail par groupe (nombre de conventions, budget alloué, contribution de la Région).",
      ] },
      { type: "bullets", items: [
        "Respect strict du périmètre : l’assistant ne consulte que les conventions accessibles à votre compte (votre service pour un chef de service, votre division pour un chef de division).",
        "Exemples de questions utiles : nombre de conventions en retard, budget alloué par province ou par secteur, synthèse des conventions en cours de visa, répartition par année ou par commune.",
        "Consultation uniquement : l’assistant ne modifie aucune donnée et n’enregistre rien dans les fiches.",
      ] },
      { type: "callout", title: "Formuler une question efficace", text: "Précisez autant que possible l’indicateur souhaité (nombre, budget, contribution de la Région), le filtre (statut, retard, commune, secteur) ou la période (année)." },
    ],
  },
  {
    title: "12. Notifications et rappels",
    intro: "La cloche en haut à droite ouvre le centre de notifications lié à votre compte et à votre périmètre.",
    blocks: [
      { type: "bullets", items: [
        "Types de notifications : créations de conventions, modifications importantes, corrections mineures regroupées et rappels d’échéance de comité.",
        "Cliquez sur une notification pour ouvrir directement la fiche concernée. Vous pouvez filtrer les notifications non lues, en marquer une comme lue ou tout marquer comme lu.",
        "Rappels d’échéance : ils s’adressent aux chefs de service, avec un rappel dans la fenêtre J−30 puis un second à J−14. Les rappels devenus sans objet disparaissent si l’échéance est mise à jour ou si la convention est clôturée.",
        "Rappels par e-mail : ils dépendent de l’activation du service d’envoi et de la présence d’une adresse e-mail valide sur votre compte.",
      ] },
      { type: "callout", title: "Déclenchement des rappels par e-mail", text: "La vérification des rappels par e-mail est déclenchée lors de l’ouverture ou de l’actualisation du centre de notifications par un utilisateur connecté. Le destinataire du rappel n’a pas besoin d’être connecté, mais aucun e-mail n’est déclenché à heure fixe si personne n’utilise l’application." },
    ],
  },
  {
    title: "13. Résoudre les difficultés courantes",
    intro: "Quelques vérifications rapides permettent de résoudre la majorité des blocages rencontrés au quotidien.",
    blocks: [
      { type: "table", headers: ["Situation", "Que faire"], rows: [
        ["Une convention n’apparaît pas", "Retirez les filtres actifs (y compris le bandeau de filtre issu du Tableau de bord). Si elle reste absente, demandez à l’administrateur de vérifier votre rattachement et celui de la fiche."],
        ["Le bouton Enregistrer n’apparaît pas", "Votre compte est en lecture seule (Directeur / DGS) ou la fiche n’appartient pas à votre périmètre d’écriture."],
        ["Mot de passe refusé ou oublié", "Pour un changement, vérifiez les règles (8 caractères minimum, majuscule, minuscule, chiffre ou caractère spécial, différent de l’identifiant et de l’ancien). En cas d’oubli, contactez l’administrateur."],
        ["Le formulaire refuse l’enregistrement", "Vérifiez les champs obligatoires signalés en rouge : intitulé arabe, intitulé français, rattachement, responsable du projet et date de session. Vérifiez aussi que la contribution de la Région ne dépasse pas le budget."],
        ["Une commune n’apparaît pas dans la liste", "Sélectionnez d’abord la ou les préfectures/provinces correspondantes : la liste des communes est filtrée automatiquement en fonction de ce choix."],
        ["La fiche a changé depuis son ouverture", "Actualisez la page, relisez les dernières valeurs enregistrées par votre collègue, puis appliquez vos modifications."],
        ["L’export Excel échoue ou est désactivé", "Assurez-vous qu’au moins une colonne est cochée. Si le nombre de conventions dépasse 5 000, ajoutez des filtres avant de relancer l’export."],
        ["Un document ne se téléverse pas", "Vérifiez qu’il s’agit d’un fichier PDF ou Word valide de 10 Mo maximum, puis attendez la fin du chargement avant de cliquer sur « Enregistrer »."],
        ["La page ne charge plus ou renvoie vers la connexion", "Vérifiez votre connexion Internet puis reconnectez-vous (les sessions expirent après 24 h ou après un changement de mot de passe depuis un autre appareil)."],
      ] },
    ],
  },
];

function docParagraph(text, options = {}) {
  return new Paragraph({
    spacing: { after: 120, line: 280 },
    children: [new TextRun({ text, font: "Arial", size: 21, color: "263545", ...options })],
  });
}

function docHeading(text, level = HeadingLevel.HEADING_1) {
  return new Paragraph({
    heading: level,
    spacing: { before: level === HeadingLevel.HEADING_1 ? 260 : 180, after: 100 },
    border: level === HeadingLevel.HEADING_1 ? {
      bottom: { color: "D8E2EC", style: BorderStyle.SINGLE, size: 8, space: 5 },
    } : undefined,
    children: [new TextRun({ text, font: "Arial", bold: true, color: level === HeadingLevel.HEADING_1 ? navy : blue })],
  });
}

function docList(items, numbered = false) {
  return items.map((item, index) => new Paragraph({
    indent: { left: 420, hanging: 220 },
    spacing: { after: 80, line: 275 },
    children: [
      new TextRun({ text: numbered ? `${index + 1}. ` : "• ", font: "Arial", bold: true, color: numbered ? orange : blue, size: 21 }),
      new TextRun({ text: item, font: "Arial", size: 21, color: "263545" }),
    ],
  }));
}

function docTable(headers, rows) {
  const cell = (text, header = false, index = 0) => new TableCell({
    width: { size: 100 / headers.length, type: WidthType.PERCENTAGE },
    shading: header
      ? { fill: navy, type: ShadingType.CLEAR }
      : index % 2 ? { fill: "F4F7FA", type: ShadingType.CLEAR } : undefined,
    margins: { top: 90, bottom: 90, left: 100, right: 100 },
    verticalAlign: "top",
    children: [new Paragraph({
      spacing: { after: 0, line: 240 },
      children: [new TextRun({ text, font: "Arial", size: header ? 18 : 17, bold: header, color: header ? "FFFFFF" : "263545" })],
    })],
  });
  const border = { style: BorderStyle.SINGLE, size: 4, color: "D6DEE7" };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: headers.map(() => 9000 / headers.length),
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((header) => cell(header, true)) }),
      ...rows.map((row, rowIndex) => new TableRow({ cantSplit: true, children: row.map((value, column) => cell(value, false, rowIndex + column)) })),
    ],
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
  });
}

async function renderDocBlock(block) {
  if (block.type === "paragraph") return [docParagraph(block.text)];
  if (block.type === "heading") return [docHeading(block.text, HeadingLevel.HEADING_2)];
  if (block.type === "bullets") return docList(block.items);
  if (block.type === "steps") return docList(block.items, true);
  if (block.type === "table") return [docTable(block.headers, block.rows), new Paragraph({ spacing: { after: 80 } })];
  if (block.type === "image") {
    const imagePath = resolve(outputDir, "screenshots", block.file);
    const imageData = await readFile(imagePath);
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 100, after: 50 },
        children: [new ImageRun({
          type: "jpg",
          data: imageData,
          transformation: { width: block.width, height: block.height },
          altText: { name: block.caption, title: block.caption, description: block.caption },
        })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 160, line: 240 },
        children: [new TextRun({ text: block.caption, font: "Arial", size: 16, italics: true, color: gray })],
      }),
    ];
  }
  if (block.type === "callout") return [
    new Paragraph({
      shading: { fill: "F3F7FB", type: ShadingType.CLEAR },
      border: { left: { color: blue, style: BorderStyle.SINGLE, size: 18, space: 8 } },
      indent: { left: 140, right: 100 },
      spacing: { before: 100, after: 140, line: 275 },
      children: [
        new TextRun({ text: `${block.title} — `, font: "Arial", size: 20, bold: true, color: navy }),
        new TextRun({ text: block.text, font: "Arial", size: 20, color: "263545" }),
      ],
    }),
  ];
  return [];
}

async function createDocx() {
  const children = [
    new Paragraph({ spacing: { before: 1500, after: 180 }, children: [new TextRun({ text: "RÉGION SOUSS MASSA", font: "Arial", bold: true, size: 24, color: orange })] }),
    new Paragraph({ spacing: { after: 220 }, children: [new TextRun({ text: "GUIDE UTILISATEUR", font: "Arial", bold: true, size: 44, color: navy })] }),
    new Paragraph({ spacing: { after: 500 }, children: [new TextRun({ text: "Suivi des conventions", font: "Arial", size: 32, color: blue })] }),
    new Paragraph({
      shading: { fill: "F2F6FA", type: ShadingType.CLEAR },
      border: { left: { color: blue, style: BorderStyle.SINGLE, size: 24, space: 10 } },
      indent: { left: 180, right: 120 },
      spacing: { before: 160, after: 500, line: 310 },
      children: [new TextRun({ text: "À destination principale des chefs de service et chefs de division\nRepères pratiques pour consulter, créer, mettre à jour, exporter et suivre les conventions.", font: "Arial", size: 24, color: navy })],
    }),
    new Paragraph({ spacing: { before: 1200 }, children: [new TextRun({ text: "Version utilisateur · Décembre 2026", font: "Arial", size: 20, color: gray })] }),
    new Paragraph({ children: [new PageBreak()] }),
  ];

  for (const section of sections) {
    children.push(docHeading(section.title));
    children.push(new Paragraph({
      spacing: { after: 150, line: 280 },
      children: [new TextRun({ text: section.intro, font: "Arial", size: 20, color: gray })],
    }));
    for (const block of section.blocks) children.push(...await renderDocBlock(block));
  }

  const footer = new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({ text: "Suivi des conventions · Guide utilisateur · ", font: "Arial", size: 16, color: gray }),
        new TextRun({ children: [PageNumber.CURRENT], font: "Arial", size: 16, color: gray }),
      ],
    })],
  });
  const document = new Document({
    creator: "Région Souss Massa",
    title: "Guide utilisateur — Suivi des conventions",
    subject: "Guide pratique destiné aux chefs de service et chefs de division",
    description: "Guide pratique d’utilisation de l’application Suivi des conventions (Région Souss Massa).",
    styles: {
      default: { document: { run: { font: "Arial", size: 21, color: "263545" } } },
      paragraphStyles: [
        { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial", size: 30, bold: true, color: navy }, paragraph: { spacing: { before: 260, after: 100 } } },
        { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: "Arial", size: 24, bold: true, color: blue }, paragraph: { spacing: { before: 180, after: 80 } } },
      ],
    },
    sections: [{
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 900, right: 900, bottom: 1000, left: 900 } },
      },
      footers: { default: footer },
      children,
    }],
  });
  await writeFile(docxPath, await Packer.toBuffer(document));
}

await mkdir(outputDir, { recursive: true });
await createDocx();
console.log(`Word: ${docxPath}`);
