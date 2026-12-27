"""Lieux autorisés à filmer, d'après les arrêtés de vidéoprotection des recueils des préfectures.

Attrap (La Quadrature du Net) indexe une partie des recueils depuis 2024 ; les sites des préfectures listent les autres.
Les noms de personnes que citent les arrêtés ne sont jamais gardés.
"""

import csv
import re
import subprocess
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict, dataclass, fields
from datetime import date
from pathlib import Path
from urllib.parse import urljoin

import requests

from .osm import USER_AGENT, ErreurSource

ATTRAP = "https://attrap.fr/api/v1/search"
GEOCODEUR = "https://data.geopf.fr/geocodage/search"
RAA_26 = "https://www.drome.gouv.fr/raa-recueils-des-actes-administratifs"
RAA_38 = "https://www.isere.gouv.fr/Publications/RAA-Recueil-des-actes-administratifs"
RAA_69 = "https://www.rhone.gouv.fr/Publications/Recueil-des-actes-administratifs-du-Rhone-RAA"
# Chaque préfecture a sa propre numérotation.
FICHIER = re.compile(r"//([^/]+)/.*telechargement/(\d+)/")
PREFECTURES = {"pref26": "26", "pref38": "38", "pref69": "69"}
# Une autorisation vaut cinq ans.
VALIDITE_ANS = 5
SCORE_MIN = 0.6
# Sans numéro, une avenue peut placer le point à un kilomètre ; une place ou une impasse, non.
COURTES = re.compile(r"(?:place|square|esplanade|parvis|impasse|passage|allée|rond-point|montée)\b", re.I)

ACTE = re.compile(r" - ((?:26|38|69)-\d{4}-\d{2}-\d{2}-\d{5}) - ?(.{3,250}?) \d+ ?$")
# Isère : l'article 1 ; Rhône : la phrase d'autorisation, où que l'arrêté la mette.
ARTICLE_1 = re.compile(r"Article 1(?!\d) ?(?:er)? ?[–:.-]? ?(.{0,2500}?)(?=Article 2\b|$)", re.I)
NOMBRE = r"\b(\d+|[a-z]+(?:-[a-z]+)*)"
LETTRES = {mot: n for n, mot in enumerate("zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize".split())}
LETTRES |= {"une": 1, "vingt": 20, "trente": 30, "quarante": 40, "cinquante": 50, "soixante": 60}
AUTORISATION_69 = re.compile(r"Le fonctionnement du système de (vidéoprotection.{0,2500}?)sous réserve")
EXTERIEURES = re.compile(NOMBRE + r" caméras?(?:[- ]nomades?)? extérieures?", re.I)
VOIE_PUBLIQUE = re.compile(NOMBRE + r" caméras?(?:[- ]nomades?)? (?:visionnant|filmant|de|sur) (?:la )?voie publique", re.I)
# Isère : « établissement « X » situé 4 rue Y à GRENOBLE, un système… »
SITUE_38 = re.compile(r"(?:établissement|périmètre du) (?:« ?)?([^»]{2,120}?)(?: ?» ?| )(?:situé|sis)e?s? (?:àà )?(.{3,160}?) (?:à|À) ([A-ZÉÈÀÂÎÔ][^,.;]{2,45}?)(?=,| un système| le système| conformément)", re.I)
# Rhône : « situé 2 rue Grolée à Lyon 2ème (69002) »
SITUE_69 = re.compile(r"vidéoprotection,? ?(?:situé|sis)e?s? (.{3,220}?) (?:à|À) ([^,;()]{2,45}?) ?\((\d{5})\)", re.I)
# Rhône jusqu'en janvier 2025 : seule la demande donne le lieu, « représentant l'établissement CCF situé 1 place X
# 69002 LYON en vue d'obtenir l'autorisation… », puis parfois « pour l'établissement situé… » si c'est le siège.
ICI_69 = r"(?:situé|sis)e?s? ([^;]{3,160}?)[ ,–-]+(69\d{3}) ([A-ZÀ-Ý][^,;]{2,45}?)"
DEMANDE_69 = re.compile(rf"représentant (?:l['’]établissement |l[ae] |l['’])?([^;]{{2,90}}?),? ?{ICI_69},? (?:en )?vue [^;]*?vid[ée]oprotection ?([^;]*)", re.I)
# Drôme : « (soit 2 caméras extérieures) au sein de l'agence bancaire située 2 rue X – 26200 VILLE » ;
# les arrêtés récents ne donnent les nombres qu'à l'article 2.
ARTICLES_26 = re.compile(r"Article 1(?:er)? ?: (?P<un>.{0,1500}?)Article 2 ?: (?P<deux>.{0,400})", re.I)
SITUE_26 = re.compile(r"(?:pour|au sein d[eu]s?) (?:(?:le |la |les |l['’])?(?:établissement|lieu de culte) |le |la |les |l['’])?(.{2,90}?),? (?:situé|sis)e?s? (.{3,160}?) ?(?:– (\d{5}) ([^,(]{2,45}?)|à ([^,(]{2,45}?) \((\d{5})\)),", re.I)
JUSQU_AU = re.compile(r"\bce,? jusqu['’]au (\d+)(?:er)? (\w+) (\d{4})")
MOIS = "janvier février mars avril mai juin juillet août septembre octobre novembre décembre".split()
# Colonnes d'une annexe de la Drôme : dossier, date du récépissé, organisme, déclarant, adresse, avis…
ADRESSE_26 = re.compile(r"(.{3,160}?)[ –-]+(\d{5}) ([A-ZÀ-Ý’' -]{2,45})")
# Civilité ou entreprise individuelle, qui porte le nom de son propriétaire.
PERSONNE = re.compile(r"\b(?:monsieur|madame|mme|mr?\.)(?!\w)|\bEI\b", re.I)
# Une fête foraine ou un festival reçoivent une autorisation de quelques jours.
DURABLE = re.compile(r"(?:durée|période) de (?:cinq|5)\b", re.I)

# L'adresse d'un refuge pour femmes victimes de violences doit rester secrète, même si un arrêté la publie.
REFUGE = re.compile(r"\b(?:sos|solidarité|solidarite)[ -]femmes?\b|femmes? victimes|violences? conjugales?", re.I)


@dataclass(frozen=True)
class Declaration:
    act_id: str
    dossier: str
    date: str
    site: str
    adresse: str
    commune: str
    exterieures: int
    voie_publique: int
    url: str
    commune_key: str = ""
    kind: str = "exterieure"
    lat: float | None = None
    lon: float | None = None
    geo_score: float | None = None

    def valable(self, jour: date) -> bool:
        return f"{int(self.date[:4]) + VALIDITE_ANS}{self.date[4:]}" >= jour.isoformat()


def actes(texte: str) -> dict[str, tuple[str, str]]:
    """Découpe un recueil d'après le pied de page : numéro de l'acte → titre, texte."""
    trouves: dict[str, tuple[str, str]] = {}
    for page in texte.split("\f"):
        page = " ".join(page.split()).replace("(s)", "s")
        if pied := ACTE.search(page):
            titre, avant = trouves.get(pied[1], (pied[2], ""))
            trouves[pied[1]] = (titre, f"{avant} {page}")
    return trouves


def lire_acte(numero: str, titre: str, texte: str, url: str) -> Declaration | None:
    """None si l'arrêté n'autorise aucune caméra dehors pour cinq ans, ou n'en dit pas le lieu."""
    article = AUTORISATION_69.search(texte) or ARTICLE_1.search(texte)
    if not article or "vidéoprotection" not in texte or not DURABLE.search(texte):
        return None
    corps = article[1]
    exterieures, voie_publique = _total(EXTERIEURES, corps), _total(VOIE_PUBLIQUE, corps)
    if exterieures + voie_publique == 0:
        return None
    if lieu := SITUE_38.search(corps):
        site, adresse, commune = lieu.groups()
    elif lieu := SITUE_69.search(corps):
        adresse, commune = lieu[1], f"{lieu[3]} {re.sub(r' \d+(er|e|ème).*', '', lieu[2])}"
        site = _site_du_titre(titre)
    elif lieu := numero.startswith("69") and _lieu_de_la_demande(corps, texte):
        site, adresse, commune = lieu
    else:
        return None
    dossier = re.search(r"\bDossier (\d\d[-pP]-?\d+|20\d{6})\b", texte) or re.search(r"\b((?:19|20)\d{2}/?\d{4}|NP\d{7})\b", f"{titre} {texte}")
    return Declaration(
        act_id=numero,
        dossier=re.sub(r"[/-]", "", dossier[1]).upper() if dossier else numero,
        date=numero[3:13],
        site="" if PERSONNE.search(site) else site.strip(" -–"),
        adresse=adresse.strip(" ,"),
        commune=commune.strip(),
        exterieures=exterieures,
        voie_publique=voie_publique,
        url=url,
        kind="voie_publique" if voie_publique else "exterieure",
    )


def _lieu_de_la_demande(corps: str, texte: str) -> tuple[str, str, str] | None:
    """None quand les caméras sont ailleurs qu'à l'adresse du demandeur : liste en annexe, bus, siège…"""
    demande = DEMANDE_69.search(texte)
    if not demande or "annexe" in corps:
        return None
    site, *ici, ailleurs = demande.groups()
    if ailleurs:
        lieu = re.search(rf"{ICI_69} *$", ailleurs, re.I)
        ici = lieu.groups() if lieu else None
    return (re.sub(r" dont le siège.*", "", site), ici[0], f"{ici[1]} {ici[2]}") if ici else None


def lire_acte_26(numero: str, titre: str, texte: str, url: str) -> Declaration | None:
    """Arrêté de la Drôme pour un seul lieu. None aussi quand l'autorisation modifiée a expiré."""
    articles = ARTICLES_26.search(texte)
    lieu = articles and SITUE_26.search(articles["un"])
    if not lieu or "vidéoprotection" not in texte:
        return None
    if fin := JUSQU_AU.search(articles["un"]):
        if fin[2] not in MOIS or date(int(fin[3]), MOIS.index(fin[2]) + 1, int(fin[1])) < date.today():
            return None
    elif not DURABLE.search(articles["un"]):
        return None
    nombres = articles["un"] if re.search("caméra", articles["un"]) else articles["deux"]
    dossier = re.search(r"n° ?(20\d{6})\b", titre, re.I)
    site, adresse, cp, commune, commune_bis, cp_bis = lieu.groups()
    if re.fullmatch(r"établissement|agence bancaire|commerce", site, re.I):
        nom = re.search(r"n° ?20\d{6} - (.+?)(?: à .*)?$", titre, re.I)
        site = nom[1] if nom else ""
    return _declaration_26(numero, dossier[1] if dossier else numero, site, adresse, f"{cp or cp_bis} {commune or commune_bis}", nombres, url)


def lire_annexe_26(numero: str, texte: str, url: str) -> list[Declaration]:
    """Annexe de la Drôme : un tableau, une ligne par lieu ; `texte` garde la mise en page de pdftotext."""
    trouvees = []
    for ligne in _lignes(texte):
        cellules = _cellules(ligne)
        dossier = next((i for i, c in enumerate(cellules) if re.fullmatch(r"20\d{6}", c)), None)
        avis = next((i for i, c in enumerate(cellules) if c.startswith("Favorable")), None)
        if dossier is None or avis is None or avis < dossier + 4:
            continue
        if lieu := ADRESSE_26.fullmatch(cellules[avis - 1]):
            d = _declaration_26(numero, cellules[dossier], cellules[dossier + 2], lieu[1], f"{lieu[2]} {lieu[3]}", cellules[avis], url)
            trouvees += [d] if d else []
    return trouvees


def _lignes(texte: str) -> list[str]:
    """Lignes du tableau : un vide les sépare, ou à défaut le milieu entre deux numéros de dossier (centrés)."""
    lignes = []
    sans_entete = re.sub(r"^.*?récépissé[^\n]*\n", "", texte, flags=re.S)
    for bloc in re.split(r"\n\s*\n", sans_entete):
        bloc = bloc.split("\n")
        centres = [i for i, t in enumerate(bloc) if re.match(r"\s*20\d{6}\b", t)]
        coupes = [0, *((a + b + 1) // 2 for a, b in zip(centres, centres[1:])), len(bloc)]
        lignes += ["\n".join(bloc[a:b]) for a, b in zip(coupes, coupes[1:])]
    return lignes


def _cellules(ligne: str) -> list[str]:
    """Regroupe en colonnes les morceaux de texte qui se chevauchent d'une ligne à l'autre."""
    colonnes: list[list] = []
    for texte in ligne.split("\n"):
        for m in re.finditer(r"\S+(?: \S+)*", texte):
            touchees = [c for c in colonnes if c[0] < m.end() and m.start() < c[1]]
            colonnes = [c for c in colonnes if c not in touchees]
            debut, fin = min([m.start(), *(c[0] for c in touchees)]), max([m.end(), *(c[1] for c in touchees)])
            colonnes.append([debut, fin, " ".join([*(c[2] for c in touchees), m[0]])])
    return [c[2] for c in sorted(colonnes)]


def _declaration_26(numero: str, dossier: str, site: str, adresse: str, commune: str, nombres: str, url: str) -> Declaration | None:
    exterieures, voie_publique = _total(EXTERIEURES, nombres), _total(VOIE_PUBLIQUE, nombres)
    if exterieures + voie_publique == 0:
        return None
    # « 14 rue X – ZA Y » : le nom de la zone égare le géocodeur.
    adresse = re.sub(r"^(\d.*?) [–-] .*", r"\1", adresse)
    return Declaration(
        act_id=numero, dossier=dossier, date=numero[3:13],
        site="" if PERSONNE.search(site) else site.strip(" -–"), adresse=adresse.strip(" ,–-"), commune=commune.strip(),
        exterieures=exterieures, voie_publique=voie_publique, url=url,
        kind="voie_publique" if voie_publique else "exterieure",
    )


def lire_recueil(texte: str, url: str) -> list[Declaration]:
    lues = [
        (lire_acte_26 if numero.startswith("26") else lire_acte)(numero, titre, acte, url)
        for numero, (titre, acte) in actes(texte).items()
    ]
    for page in texte.split("\f"):
        pied = ACTE.search(" ".join(page.split()))
        if pied and pied[1].startswith("26"):
            lues += lire_annexe_26(pied[1], page, url)
    return [d for d in lues if d and not REFUGE.search(d.site)]


def dernieres(declarations: list[Declaration]) -> list[Declaration]:
    """Un renouvellement ou une modification remplace l'arrêté précédent du même dossier.

    La Drôme ouvre un dossier à chaque demande : c'est l'adresse qui les relie.
    """
    gardees = {}
    for d in sorted(declarations, key=lambda d: (d.date, d.act_id)):
        cle = cle_commune(d.commune) + re.sub(r"\W+", " ", d.adresse).lower() if d.act_id.startswith("26") else d.dossier
        gardees[d.act_id[:2], cle] = d
    return list(gardees.values())


def cle_commune(nom: str) -> str:
    """« Saint-Martin-d'Hères » → SAINT-MARTIN-D-HERES ; les arrondissements de Lyon → LYON."""
    sans_accent = unicodedata.normalize("NFD", nom).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Z]+", "-", re.sub(r"\d.*", "", sans_accent).upper()).strip("-")


def _total(motif: re.Pattern, texte: str) -> int:
    return sum(_nombre(n) for n in motif.findall(texte))


def _nombre(mot: str) -> int:
    """« 12 », « trente-deux » ou « quatre-vingt-quinze » ; 0 pour « aucune » ou « des »."""
    if mot.isdigit():
        return int(mot)
    mot, quatre_vingts = re.subn(r"^quatre-vingts?-?", "", mot.lower())
    morceaux = [LETTRES.get(m, 0) for m in mot.split("-") if m]
    return 80 * quatre_vingts + sum(morceaux) if all(morceaux) else 0


def _site_du_titre(titre: str) -> str:
    _, separateur, apres = re.sub(r"\.?odt\b", "", titre).partition("vidéoprotection")
    if not separateur:
        return ""
    morceaux = [m for m in re.split(r" [-–] ?", apres.strip(" -–:")) if not re.fullmatch(r"\d{8}|(?:Lyon|Villeurbanne)(?:[ -]*\d.*)?", m.strip(), re.I)]
    return morceaux[0] if morceaux else ""


# ——— Collecte ———


def recueils(prefecture: str, depuis: str, mot: str = '"vidéoprotection"') -> list[dict]:
    """Recueils d'Attrap qui contiennent le mot, du plus récent au plus ancien."""
    trouves, page = [], 1
    while True:
        lu = _lire(ATTRAP, {"s": mot, "administration": prefecture, "sort": "desc", "start_date": depuis, "page": page})
        trouves += lu["elements"]
        if not lu["elements"] or len(trouves) >= lu["total"]:
            return trouves
        page += 1


def recueils_drome(depuis: str) -> list[dict]:
    """Recueils que liste le site de la préfecture de la Drôme, mois par mois."""
    trouves = {}
    debut = date.fromisoformat(depuis)
    for annee, mois in ((a, m) for a in range(debut.year, date.today().year + 1) for m in range(1, 13) if (a, m) >= (debut.year, debut.month)):
        for page in range(10):
            nouveaux = {r["id"]: r for r in _pdf(_page(RAA_26, {"month": mois, "year": annee, "page": page}), RAA_26)}
            if not nouveaux.keys() - trouves.keys():
                break
            trouves |= nouveaux
    return list(trouves.values())


def recueils_du_site(accueil: str, depuis: str) -> list[dict]:
    """Recueils de l'Isère ou du Rhône : on descend de l'accueil aux années, puis aux mois ou à la page de chaque recueil."""
    trouves, vues, a_lire = {}, set(), [accueil]
    while a_lire:
        vues.update(a_lire)
        # Au-delà de deux pages à la fois, les préfectures coupent la connexion.
        with ThreadPoolExecutor(2) as fils:
            pages = list(fils.map(_page, a_lire))
        trouves |= {r["id"]: r for page in pages for r in _pdf(page, accueil)}
        # L'Isère range ses liens dans un menu déroulant : <option value=Publications/…>.
        liens = {urljoin(accueil, f"/{lien}") for page in pages for lien in re.findall(r'(?:href="/|<option value=)(Publications/[^" >]*)', page)}
        a_lire = sorted(lien for lien in liens - vues if lien.startswith(f"{accueil}/") and _assez_recent(lien, depuis))
    return list(trouves.values())


def _assez_recent(lien: str, depuis: str) -> bool:
    """D'après la dernière année du lien, et son mois s'il en dit un : « …-2021/Recueils-de-decembre »."""
    annees, mots = re.findall(r"20\d\d", lien), re.split(r"\W", lien.upper())
    if not annees:
        return True
    mois = next((n for n, m in enumerate(MOIS, 1) if cle_commune(m) in mots), 12)
    # Le Rhône a déjà les pages vides de l'an prochain.
    return f"{annees[-1]}-{mois:02}" >= depuis[:7] and int(annees[-1]) <= date.today().year


def _pdf(page: str, site: str) -> list[dict]:
    return [
        {"id": numero.replace("/", "-"), "url": urljoin(site, lien)}
        for lien, numero in re.findall(r'href="(/[^"]*telechargement/(\d+/\d+)/file/[^"]*\.pdf)"', page)
    ]


def _page(url: str, parametres: dict | None = None) -> str:
    return _lire(url, parametres or {}, lambda reponse: reponse.text)


def texte_du_recueil(recueil: dict, cache: Path) -> str | None:
    """Texte du PDF, gardé en cache. None si la préfecture ne le sert plus."""
    texte = cache / f"{recueil['id']}.txt"
    if not texte.exists():
        reponse = requests.get(recueil["url"], headers={"User-Agent": USER_AGENT}, timeout=180)
        if reponse.status_code != 200:
            return None
        subprocess.run(["pdftotext", "-layout", "-", str(texte)], input=reponse.content, check=True, stderr=subprocess.DEVNULL)
    return texte.read_text(encoding="utf-8")


def geocoder(d: Declaration) -> Declaration | None:
    """Place la déclaration, ou None si l'adresse est introuvable ou trop vague pour la commune."""
    trouve = _lire(GEOCODEUR, {"q": f"{d.adresse} {d.commune}", "limit": 1})["features"]
    if not trouve or trouve[0]["properties"]["score"] < SCORE_MIN:
        return None
    if trouve[0]["properties"]["type"] != "housenumber" and not COURTES.match(trouve[0]["properties"]["name"]):
        return None
    lieu, (lon, lat) = trouve[0]["properties"], trouve[0]["geometry"]["coordinates"]
    return Declaration(**asdict(d) | {"commune_key": cle_commune(lieu["city"]), "lat": lat, "lon": lon, "geo_score": round(lieu["score"], 2)})


def _colonnes(chemin: Path) -> list[dict]:
    if not chemin.exists():
        return []
    with open(chemin, encoding="utf-8", newline="") as fichier:
        return list(csv.DictReader(fichier))


def recueillir(sortie: Path, cache: Path, depuis: str, communes: set[str], villes: Path) -> None:
    """`villes` détaille à la main les réseaux municipaux : leurs dossiers ne sont pas repris ici.

    Un nom de site vidé à la relecture (celui d'une personne) reste vide aux collectes suivantes.
    """
    # Deux départements peuvent donner le même numéro de dossier.
    detailles = {(ligne["act_id"][:2], ligne["dossier"].split("-")[0]) for ligne in _colonnes(villes)}
    anonymes = {(ligne["act_id"][:2], ligne["dossier"]) for ligne in _colonnes(sortie) if not ligne["site"]}
    cache.mkdir(parents=True, exist_ok=True)
    connus = {f for p in PREFECTURES for r in recueils(p, depuis, "préfecture") for f in FICHIER.findall(r["url"])}
    des_sites = recueils_drome(depuis) + recueils_du_site(RAA_38, depuis) + recueils_du_site(RAA_69, depuis)
    listes = [r for p in PREFECTURES for r in recueils(p, depuis)] + [r for r in des_sites if not connus.intersection(FICHIER.findall(r["url"]))]
    with ThreadPoolExecutor(4) as fils:
        textes = list(fils.map(lambda r: texte_du_recueil(r, cache), listes))
    perdus = sum(t is None for t in textes)
    lues = [
        d
        for recueil, texte in zip(listes, textes)
        for d in lire_recueil(texte or "", recueil["url"])
        if (d.act_id[:2], d.dossier) not in detailles
    ]
    with ThreadPoolExecutor(4) as fils:
        placees = list(fils.map(geocoder, (d for d in dernieres(lues) if d.valable(date.today()))))
    gardees = sorted((d for d in placees if d and d.commune_key in communes), key=lambda d: d.act_id)
    with open(sortie, "w", encoding="utf-8", newline="") as fichier:
        plume = csv.DictWriter(fichier, [f.name for f in fields(Declaration)], lineterminator="\n")
        plume.writeheader()
        plume.writerows(asdict(d) | ({"site": ""} if (d.act_id[:2], d.dossier) in anonymes else {}) for d in gardees)
    print(f"{len(listes)} recueils, dont {perdus} disparus ; {len(lues)} arrêtés avec caméras dehors, "
          f"{sum(d is None for d in placees)} sans adresse claire ; {len(gardees)} lieux gardés")


def _lire(url: str, parametres: dict, extraire=requests.Response.json, essais: int = 6):
    erreur = ""
    for essai in range(essais):
        time.sleep(3 * essai)
        try:
            reponse = requests.get(url, params=parametres, headers={"User-Agent": USER_AGENT}, timeout=60)
            reponse.raise_for_status()
            return extraire(reponse)
        except (requests.RequestException, ValueError) as exc:
            erreur = str(exc)
    raise ErreurSource(f"{url} inutilisable : {erreur}")
