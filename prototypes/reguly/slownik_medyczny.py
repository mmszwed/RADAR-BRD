"""Słownik medyczny reguł RADAR BRD. Wzorce: małe litery, bez polskich znaków, regex; silnik dodaje granicę słowa z przodu."""
import re

URAZ_TYP = {  # injury_type -> wzorce (rzeczowniki, czasowniki, przymiotniki, skróty, łacina, angielski, literówki)
    "fracture": [
        r"zlam\w*", r"zlam\.", r"zlaman\w*", r"zlamaine", r"zlamnie\w*", r"fract\w*", r"fraktur\w*",
        r"fx\b", r"frx\b", r"peknie\w* kosci", r"pekn\w* kosc\w*", r"odlamk\w*", r"fracture\w*",
    ],
    "dislocation": [
        r"zwichn\w*", r"zwich\.", r"zwichnicie\w*", r"zwihnie\w*", r"podwichn\w*", r"luxatio\w*",
        r"luksac\w*", r"dislocat\w*", r"dislok\w*",
    ],
    "sprain": [
        r"skrec\w*", r"skrecz\w*", r"skr\.", r"distorsio\w*", r"distors\w*", r"sprain\w*",
        r"naderw\w* wiezad\w*", r"naderwan\w*", r"nadwereze\w*", r"naderw\w*",
    ],
    "head_injury": [
        r"wstrzas\w* mozg\w*", r"wstrzasn\w*", r"wstrzsn\w*", r"commotio\w*", r"uraz\w* glow\w*",
        r"uraz\w* czaszkow\w*", r"concussion\w*", r"tbi\b", r"krwiak\w* (nadtwardowk|podtwardowk)\w*",
    ],
    "wound": [
        r"rana\w*", r"ran(?:y|ie|e|ami|ach|om)\b", r"rozci[ea]\w*", r"vulnus\w*", r"laceratio\w*",
        r"wound\w*", r"rana szarpan\w*", r"szarpan\w* ran\w*", r"ciet\w* ran\w*", r"otwart\w* uraz\w*",
    ],
    "contusion": [
        r"stlucz\w*", r"stluczen\w*", r"stlucznie", r"stl\.?", r"contusio\w*", r"contus\w*",
        r"potluczen\w*", r"kontuz\w*",
    ],
    "abrasion": [
        r"otar\w*", r"otarc\w*", r"abrasio\w*", r"abras\w*", r"excoriatio\w*", r"zdar\w* naskork\w*",
        r"starcie\w* naskork\w*", r"naskork\w*",
    ],
}

OKOLICA = {  # body_region -> wzorce; kolejność: wrist, hand, knee, ankle, foot, face, head, neck, chest, abdomen, back, pelvis, upper_limb, lower_limb, multiple
    "wrist": [
        r"nadgarst\w*", r"nadg\.", r"nadgarsk\w*", r"dalsz\w* nasad\w* (?:kosci|k\.) promieniow\w*",
        r"nasad\w* dalsz\w* (?:kosci|k\.) promieniow\w*", r"dalsz\w* (?:koniec|konca|czesc\w*) (?:kosci|k\.) promieniow\w*", r"kosc\w* lodeczkow\w*", r"lodeczkow\w*", r"radius dist\w*",
        r"colles\w*", r"smith\w*", r"wrist\w*",
    ],
    "hand": [
        r"dlon\w*", r"srodreczn\w*", r"srodrecz\w*", r"kciuk\w*", r"kcuik\w*",
        r"pal[ce]\w* (reki|dloni)\w*", r"pal[ce]\w* r\.", r"hand\w*", r"metacarp\w*",
    ],
    "knee": [
        r"kolan\w*", r"kol\.", r"rzepk\w*", r"genus?\b", r"knee\w*", r"menisk\w*", r"acl\b",
    ],
    "ankle": [
        r"kostk\w* (boczn|przysrodk|bocznej|przysrodkowej)\w*", r"kostki (lewej|prawej)",
        r"staw\w* skokow\w*", r"skokow\w*", r"skokwy\w*", r"ankle\w*", r"ankel\w*",
        r"talocrural\w*", r"kostk\w* skokow\w*",
    ],
    "foot": [
        r"stop(?:a|y|ie|e|ach|ami|om)\b", r"pal[ce]\w* stop\w*", r"srodstop\w*", r"piet[ay]\b",
        r"piete\b", r"kosc\w* pietow\w*", r"foot\w*", r"stopy\b",
    ],
    "face": [
        r"nos(?:a|ie|em|u)?\b", r"luk\w* brwiow\w*", r"brwi\w*", r"zuchw\w*", r"szczek\w*",
        r"zeby\b", r"zebow\w*", r"zeba\b", r"twarz\w*", r"oczodol\w*", r"jarzm\w*", r"face\w*",
        r"mandibul\w*", r"maxill\w*",
    ],
    "head": [
        r"czasz\w*", r"glow\w*", r"skalp\w*", r"owlosion\w*", r"skor\w* glow\w*", r"potyl\w*",
        r"ciemieni\w*", r"skron\w*", r"crani\w*", r"head\w*",
    ],
    "neck": [
        r"kregoslup szyjn\w*", r"kr\. szyjn\w*", r"szyjn\w*", r"szyja\b", r"szyi\b", r"szyje\b",
        r"kark\w*", r"cervic\w*",
    ],
    "chest": [
        r"klatk\w*", r"piers[i]\b", r"zebr(?:a|y|om|ach|ami)\b", r"zeber\b", r"zebro\b",
        r"mostk\w*", r"thorax\w*", r"thorac\w*",
    ],
    "abdomen": [
        r"brzuch\w*", r"brzusz\w*", r"sledzion\w*", r"watrob\w*", r"jelit\w*", r"nerk\w*",
        r"abdom\w*", r"trzustk\w*",
    ],
    "back": [
        r"plecy\b", r"plecach\b", r"plecow\w*", r"kregoslup\w*", r"ledzw\w*", r"grzbiet\w*",
        r"lopatk\w*", r"kr\. piersiow\w*", r"odcink\w* piersiow\w*", r"odcink\w* ledzw\w*",
    ],
    "pelvis": [
        r"miedn\w*", r"biodr\w*", r"kosc\w* krzyzow\w*", r"krzyzow\w*", r"sacrum\w*", r"panew\w*",
        r"pelvi\w*", r"symfiz\w*", r"kosc\w* lonow\w*", r"lonow\w*",
    ],
    "upper_limb": [
        r"bark\w*", r"ramie\w*", r"przedram\w*", r"lokiec\w*", r"lokc\w*", r"kosc\w* ramienn\w*",
        r"kosc\w* lokciow\w*", r"obojczyk\w*",
        r"kosc\w* promieniow\w*", r"k\. (?:promieniow|lokciow|ramienn)\w*", r"humerus\w*", r"radius\w*", r"ulna\w*",
    ],
    "lower_limb": [
        r"udo\b", r"uda\b", r"udzie\w*", r"udow\w*", r"podudz\w*", r"piszczel\w*", r"strzalk\w*",
        r"szyjk\w* (kosci )?udow\w*", r"nog[aiey]\b", r"femur\w*", r"tibia\w*", r"fibul\w*",
    ],
    "multiple": [
        r"wielonarzadow\w*", r"politrauma\w*", r"polytrauma\w*", r"liczne (obrazenia|urazy)\w*",
        r"mnogie (obrazenia|urazy)\w*", r"wielourazow\w*", r"wielomiejscow\w*", r"multitrauma\w*",
        r"wielokrotn\w* (uraz|obrazen)\w*",
    ],
}

STRONA = {  # left / right / bilateral
    "left": [r"lew\w*", r"sin\.", r"sinistr\w*", r"l(?=\s*(?:$|[,;)]))"],
    "right": [r"prawy\w*", r"prawa\w*", r"prawej\w*", r"prawe\w*", r"prawego\w*", r"pr\.", r"dex\.", r"dextr\w*",
              r"p(?=\s*(?:$|[,;)]))"],
    "bilateral": [r"obustronn\w*", r"oboustronn\w*", r"bilat\w*", r"obie\b", r"oba\b",
                  r"obu (rek|nog|stop|kolan|dloni|barkow|oczu|ramion)\w*"],
}

PODEJRZENIE = [  # przed lub obok rozpoznania
    r"podejrz\w*", r"prawdopodob\w*", r"mozliw\w*", r"do wykluczen\w*", r"susp\.?", r"suspect\w*",
    r"wstepnie", r"\?", r"cech\w* .{0,40}do weryfikacji", r"do weryfikacji",
]

WYKLUCZENIE_PRZED = [  # przed rozpoznaniem
    r"nie stwierdzono", r"nie stwierdza\w*", r"nie wykazano", r"nie wykazalo", r"nie wykazuj\w*",
    r"bez cech\w*", r"bez\b", r"brak\w*", r"wykluczono", r"nie potwierdzono", r"bez zmian",
    r"nie rozpoznano", r"nie wykryto", r"nie uwidoczniono", r"nie obserwuje sie", r"nie ma", r"ani", r"negatywn\w*",
]

WYKLUCZENIE_PO = [  # po rozpoznaniu
    r"neg\.?", r"\(-\)", r"nie stwierdzono", r"wykluczon\w*", r"-\s*nie", r":\s*nie", r"ujemn\w*",
]

BEZ_ZMIAN_KOSTNYCH = [  # wykluczenie złamania bez słowa "złamanie"
    r"bez zmian kostn\w*", r"bez zmian urazow\w* kosc\w*", r"bez cech zlam\w*", r"rtg bez zmian",
    r"kosci bez zmian",
]

BADANIE = {  # typ badania -> wzorce
    "XR": [r"rtg\w*", r"rentgen\w*", r"zdj\w* rtg", r"zdj\w* rentgen\w*", r"x-?ray\w*", r"x ray\w*"],
    "CT": [r"tk\b", r"tomograf\w*", r"tomogr\w*", r"angio-?tk\w*", r"ct\b"],
    "MR": [r"mr\b", r"mri\b", r"rezonans\w*"],
    "US": [r"usg\w*", r"ultrasonograf\w*", r"ultrason\w*", r"fast\b", r"e-?fast\b"],
}

HOSPITALIZACJA_TAK = [
    r"przyjet\w* na oddzial\w*", r"przyjet\w* do szpital\w*", r"przyjec\w* do szpital\w*",
    r"hospitalizowan\w*", r"skierowan\w* na oddzial\w*", r"oit\b", r"oiom\b",
    r"przekazan\w* na oddzial\w*", r"pozostaje w szpitalu",
    r"przyj\w*\.? na oddz\w*", r"hospitalizacj\w*",
]

HOSPITALIZACJA_NIE = [
    r"nie wymaga\w* (?:przyjecia|hospitalizacji|pobytu)\w*", r"nie wymaga\w* hospitalizacji",
    r"wypisan\w* do domu", r"do domu", r"zwolnion\w* do domu", r"leczenie ambulatoryjn\w*",
    r"bez hospitalizacji", r"odmow\w* hospitalizacj\w*", r"w trybie ambulatoryjn\w*", r"ambulatoryjn\w*",
]

OPERACJA_TAK = [  # kwalifikacja do operacji NIE jest operacją
    r"operac\w*", r"operowan\w*", r"zaopatrz\w* operacyjn\w*", r"zespolen\w*", r"orif\b",
    r"osteosynte\w*", r"blok\w* operacyjn\w*", r"artroskop\w*",
]

OPERACJA_NIE = [
    r"leczenie zachowawcz\w*", r"zachowawcz\w*", r"bez leczenia operacyjn\w*",
    r"nie wymaga\w* (leczenia )?operacyjn\w*", r"nie wymaga\w* operacji",
    r"nie kwalifikuj\w* sie do operacji", r"bez operacji", r"bez zabiegu operacyjn\w*", r"bez leczenia zabiegow\w*",
]

WIEK = [  # grupa nazwana lat = wiek w latach
    r"(?P<lat>\d{1,3})\s*-?\s*letni\w*",
    r"l\.\s*(?P<lat>\d{1,3})\b",
    r"lat\s*(?P<lat>\d{1,3})\b",
    r"(?P<lat>\d{1,3})\s*l\.",
    r"(?P<lat>\d{1,3})\s*lat\b",
    r"(?P<lat>\d{1,3})\s*lata\b",
    r"wiek:?\s*(?P<lat>\d{1,3})\b",
    r"(?P<lat>\d{1,3})\s*r\.?\s*z\b",
    r"(?P<lat>\d{1,3})\s*yo\b",
    r"(?P<lat>\d{1,3})\s*y/?o\b",
    r"pac\.?\s*(?P<lat>\d{1,3})\b",
]

DZIECKO = [  # słowa oznaczające dziecko, gdy brak liczby (wiek 0-17)
    r"dziec(?:ko|ka|ku|kiem)\b", r"chlopi\w*", r"dziewczynk\w*", r"niemowl\w*", r"uczen\b",
    r"uczennic\w*",
]

BEZ_URAZOW = [
    r"bez obrazen\w*", r"bez urazow\w*", r"bez widocznych obrazen\w*",
    r"bez uchwytnych zmian urazow\w*",
]

OBJAWY = [  # objawy, które NIE są rozpoznaniem
    r"bol\w*", r"bolesn\w*", r"obrzek\w*", r"tkliwos\w*", r"krwiak\w*", r"ograniczon\w* ruchom\w*",
    r"ograniczeni\w* ruchomosc\w*", r"zasinien\w*",
]

SLOWA_MEDYCZNE = [  # ogólne rdzenie medyczne do wykrywania nieobsłużonej treści
    r"uraz\w*", r"rozpozn\w*", r"rtg\w*", r"tk\b", r"usg\w*", r"mr\b", r"gips\w*", r"unieruchom\w*",
    r"szyn\w*", r"szyc\w*", r"opatrz\w*", r"konsult\w*", r"oddzial\w*", r"przytomn\w*", r"gcs\b",
    r"nzk\b", r"zlam\w*", r"stl\w*", r"skrec\w*", r"zwichn\w*", r"rann\w*",
    r"ran(?:a|y|ie|e|ami|ach|om)\b", r"otar\w*", r"krwaw\w*",
]

PRZYKLADY = [  # (tekst już znormalizowany: małe litery, bez ogonków, grupa, klucz oczekiwany)
    # URAZ_TYP
    ("zlamanie dalszej nasady kosci promieniowej", "URAZ_TYP", "fracture"),
    ("zlam. kosci udowej", "URAZ_TYP", "fracture"),
    ("fx zebra", "URAZ_TYP", "fracture"),
    ("zlamaine kosci nosa", "URAZ_TYP", "fracture"),
    ("fractura colli femoris", "URAZ_TYP", "fracture"),
    ("zwichniecie barku", "URAZ_TYP", "dislocation"),
    ("luxatio humeri", "URAZ_TYP", "dislocation"),
    ("podwichniecie lokcia", "URAZ_TYP", "dislocation"),
    ("zwichnicie palca", "URAZ_TYP", "dislocation"),
    ("skrecenie stawu skokowego", "URAZ_TYP", "sprain"),
    ("distorsio kolana", "URAZ_TYP", "sprain"),
    ("naderwanie wiezadla krzyzowego", "URAZ_TYP", "sprain"),
    ("skr. nadgarstka", "URAZ_TYP", "sprain"),
    ("wstrzas mozgu", "URAZ_TYP", "head_injury"),
    ("commotio cerebri", "URAZ_TYP", "head_injury"),
    ("uraz glowy bez utraty przytomnosci", "URAZ_TYP", "head_injury"),
    ("concussion po upadku", "URAZ_TYP", "head_injury"),
    ("rana cieta lokcia", "URAZ_TYP", "wound"),
    ("vulnus contusum", "URAZ_TYP", "wound"),
    ("rozciecie skory brwi", "URAZ_TYP", "wound"),
    ("laceratio dloni", "URAZ_TYP", "wound"),
    ("stluczenie klatki piersiowej", "URAZ_TYP", "contusion"),
    ("stl. kolana", "URAZ_TYP", "contusion"),
    ("contusio capitis", "URAZ_TYP", "contusion"),
    ("potluczenie ramienia", "URAZ_TYP", "contusion"),
    ("stlucznie lokcia", "URAZ_TYP", "contusion"),
    ("otarcie skory kolana", "URAZ_TYP", "abrasion"),
    ("abrasio cutis", "URAZ_TYP", "abrasion"),
    ("zdarcie naskorka przedramienia", "URAZ_TYP", "abrasion"),
    # OKOLICA
    ("zlamanie nadgarstka", "OKOLICA", "wrist"),
    ("kosc lodeczkowata", "OKOLICA", "wrist"),
    ("uraz dloni", "OKOLICA", "hand"),
    ("uraz kciuka", "OKOLICA", "hand"),
    ("palec reki", "OKOLICA", "hand"),
    ("kolano lewe", "OKOLICA", "knee"),
    ("rzepka", "OKOLICA", "knee"),
    ("staw skokowy", "OKOLICA", "ankle"),
    ("kostka boczna", "OKOLICA", "ankle"),
    ("kostka brukowa", "OKOLICA", None),
    ("stopa", "OKOLICA", "foot"),
    ("pieta", "OKOLICA", "foot"),
    ("palec stopy", "OKOLICA", "foot"),
    ("twarz", "OKOLICA", "face"),
    ("luk brwiowy", "OKOLICA", "face"),
    ("nos", "OKOLICA", "face"),
    ("zeby", "OKOLICA", "face"),
    ("uraz czaszki", "OKOLICA", "head"),
    ("glowa", "OKOLICA", "head"),
    ("kregoslup szyjny", "OKOLICA", "neck"),
    ("szyja", "OKOLICA", "neck"),
    ("zebra", "OKOLICA", "chest"),
    ("klatka piersiowa", "OKOLICA", "chest"),
    ("brzuch", "OKOLICA", "abdomen"),
    ("sledziona", "OKOLICA", "abdomen"),
    ("kregoslup ledzwiowy", "OKOLICA", "back"),
    ("plecy", "OKOLICA", "back"),
    ("biodro", "OKOLICA", "pelvis"),
    ("miednica", "OKOLICA", "pelvis"),
    ("obojczyk", "OKOLICA", "upper_limb"),
    ("lokiec", "OKOLICA", "upper_limb"),
    ("udo", "OKOLICA", "lower_limb"),
    ("piszczel", "OKOLICA", "lower_limb"),
    ("wielonarzadowe obrazenia", "OKOLICA", "multiple"),
    # STRONA
    ("zlamanie lewego kolana", "STRONA", "left"),
    ("sin. kolano", "STRONA", "left"),
    ("prawy nadgarstek", "STRONA", "right"),
    ("dex. dloni", "STRONA", "right"),
    ("obustronnie", "STRONA", "bilateral"),
    ("obie stopy", "STRONA", "bilateral"),
    # PODEJRZENIE
    ("podejrzenie zlamania", "PODEJRZENIE", "*"),
    ("prawdopodobnie skrecenie", "PODEJRZENIE", "*"),
    ("zlamanie kosci ?", "PODEJRZENIE", "*"),
    ("do wykluczenia pekniecia", "PODEJRZENIE", "*"),
    ("cechy zwichniecia do weryfikacji", "PODEJRZENIE", "*"),
    # WYKLUCZENIE_PRZED
    ("nie stwierdzono zlamania", "WYKLUCZENIE_PRZED", "*"),
    ("brak zmian urazowych", "WYKLUCZENIE_PRZED", "*"),
    ("bez cech zlamania", "WYKLUCZENIE_PRZED", "*"),
    ("wykluczono urazu", "WYKLUCZENIE_PRZED", "*"),
    # WYKLUCZENIE_PO
    ("zlamanie wykluczone", "WYKLUCZENIE_PO", "*"),
    ("kosci bez zmian neg.", "WYKLUCZENIE_PO", "*"),
    ("zlamanie (-)", "WYKLUCZENIE_PO", "*"),
    ("ujemny wynik", "WYKLUCZENIE_PO", "*"),
    # BEZ_ZMIAN_KOSTNYCH
    ("bez zmian kostnych", "BEZ_ZMIAN_KOSTNYCH", "*"),
    ("bez cech zlamania", "BEZ_ZMIAN_KOSTNYCH", "*"),
    ("rtg bez zmian", "BEZ_ZMIAN_KOSTNYCH", "*"),
    ("kosci bez zmian", "BEZ_ZMIAN_KOSTNYCH", "*"),
    ("bez zmian urazowych kosci", "BEZ_ZMIAN_KOSTNYCH", "*"),
    # BADANIE
    ("rtg kolana", "BADANIE", "XR"),
    ("rentgen klatki piersiowej", "BADANIE", "XR"),
    ("zdjecie rtg", "BADANIE", "XR"),
    ("x-ray nadgarstka", "BADANIE", "XR"),
    ("tk glowy", "BADANIE", "CT"),
    ("tomografia komputerowa", "BADANIE", "CT"),
    ("angio-tk", "BADANIE", "CT"),
    ("mr kolana", "BADANIE", "MR"),
    ("rezonans magnetyczny", "BADANIE", "MR"),
    ("usg jamy brzusznej", "BADANIE", "US"),
    ("e-fast", "BADANIE", "US"),
    # HOSPITALIZACJA
    ("przyjety na oddzial chirurgii", "HOSPITALIZACJA_TAK", "*"),
    ("hospitalizowany", "HOSPITALIZACJA_TAK", "*"),
    ("skierowany na oddzial", "HOSPITALIZACJA_TAK", "*"),
    ("oit", "HOSPITALIZACJA_TAK", "*"),
    ("pozostaje w szpitalu", "HOSPITALIZACJA_TAK", "*"),
    ("wypisany do domu", "HOSPITALIZACJA_NIE", "*"),
    ("leczenie ambulatoryjne", "HOSPITALIZACJA_NIE", "*"),
    ("bez hospitalizacji", "HOSPITALIZACJA_NIE", "*"),
    # OPERACJA
    ("operacja", "OPERACJA_TAK", "*"),
    ("zespolenie gwozdziem", "OPERACJA_TAK", "*"),
    ("artroskopia kolana", "OPERACJA_TAK", "*"),
    ("orif", "OPERACJA_TAK", "*"),
    ("leczenie zachowawcze", "OPERACJA_NIE", "*"),
    ("zachowawczo", "OPERACJA_NIE", "*"),
    ("nie wymaga operacji", "OPERACJA_NIE", "*"),
    # WIEK (oczekiwana wartość grupy lat)
    ("34-letni mezczyzna", "WIEK", "34"),
    ("pacjentka 61 letnia", "WIEK", "61"),
    ("pac. 45", "WIEK", "45"),
    ("pacjent l. 72", "WIEK", "72"),
    ("pacjent lat 19", "WIEK", "19"),
    ("8 lat", "WIEK", "8"),
    ("wiek: 27", "WIEK", "27"),
    ("17 r.z.", "WIEK", "17"),
    ("55yo", "WIEK", "55"),
    ("63 y/o", "WIEK", "63"),
    ("34 l.", "WIEK", "34"),
    # DZIECKO / BEZ_URAZOW / OBJAWY / SLOWA_MEDYCZNE
    ("dziecko 5 lat", "DZIECKO", "*"),
    ("chlopiec", "DZIECKO", "*"),
    ("dziewczynka", "DZIECKO", "*"),
    ("niemowle", "DZIECKO", "*"),
    ("uczen szkoly", "DZIECKO", "*"),
    ("dziewczyna 25 lat", "DZIECKO", None),
    ("bez obrazen", "BEZ_URAZOW", "*"),
    ("bez urazow", "BEZ_URAZOW", "*"),
    ("bez widocznych obrazen", "BEZ_URAZOW", "*"),
    ("bol glowy", "OBJAWY", "*"),
    ("obrzek kolana", "OBJAWY", "*"),
    ("tkliwosc", "OBJAWY", "*"),
    ("krwiak", "OBJAWY", "*"),
    ("ograniczenie ruchomosci", "OBJAWY", "*"),
    ("zasinienie", "OBJAWY", "*"),
    ("uraz kolana", "SLOWA_MEDYCZNE", "*"),
    ("gips na przedramie", "SLOWA_MEDYCZNE", "*"),
    ("szyna", "SLOWA_MEDYCZNE", "*"),
    ("opatrzono rane", "SLOWA_MEDYCZNE", "*"),
    ("przytomny", "SLOWA_MEDYCZNE", "*"),
    ("rano przyszedl", "SLOWA_MEDYCZNE", None),
]

GRUPY = {
    "URAZ_TYP": URAZ_TYP, "OKOLICA": OKOLICA, "STRONA": STRONA, "PODEJRZENIE": PODEJRZENIE,
    "WYKLUCZENIE_PRZED": WYKLUCZENIE_PRZED, "WYKLUCZENIE_PO": WYKLUCZENIE_PO,
    "BEZ_ZMIAN_KOSTNYCH": BEZ_ZMIAN_KOSTNYCH, "BADANIE": BADANIE,
    "HOSPITALIZACJA_TAK": HOSPITALIZACJA_TAK, "HOSPITALIZACJA_NIE": HOSPITALIZACJA_NIE,
    "OPERACJA_TAK": OPERACJA_TAK, "OPERACJA_NIE": OPERACJA_NIE, "WIEK": WIEK, "DZIECKO": DZIECKO,
    "BEZ_URAZOW": BEZ_URAZOW, "OBJAWY": OBJAWY, "SLOWA_MEDYCZNE": SLOWA_MEDYCZNE,
}


def _kompiluj(wzorzec):
    return re.compile(r"(?<![a-z0-9])(?:" + wzorzec + ")")


def _klucz_dla(nazwa, tekst):
    """Zwraca: dla dict -> pierwszy klucz, którego wzorzec pasuje; dla WIEK -> wartość lat;
    dla list -> '*' jeśli jakikolwiek pasuje; None gdy nic nie pasuje."""
    grupa = GRUPY[nazwa]
    if nazwa == "WIEK":
        for wzorzec in grupa:
            m = _kompiluj(wzorzec).search(tekst)
            if m:
                return m.group("lat")
        return None
    if isinstance(grupa, dict):
        for klucz, wzorce in grupa.items():
            if any(_kompiluj(w).search(tekst) for w in wzorce):
                return klucz
        return None
    return "*" if any(_kompiluj(w).search(tekst) for w in grupa) else None


if __name__ == "__main__":
    import sys

    bledy_kompilacji = []
    liczba_wzorcow = 0
    for nazwa, grupa in GRUPY.items():
        if isinstance(grupa, dict):
            wszystkie = [w for wz in grupa.values() for w in wz]
        else:
            wszystkie = list(grupa)
        for w in wszystkie:
            liczba_wzorcow += 1
            try:
                _kompiluj(w)
            except re.error as e:
                bledy_kompilacji.append(f"{nazwa}: {w!r} -> {e}")

    bledy = []
    for tekst, nazwa, oczekiwany in PRZYKLADY:
        wynik = _klucz_dla(nazwa, tekst)
        if wynik != oczekiwany:
            bledy.append(f"{nazwa} | {tekst!r}: oczekiwano {oczekiwany!r}, jest {wynik!r}")

    print(f"Wzorcow: {liczba_wzorcow}, przykladow: {len(PRZYKLADY)}")
    if bledy_kompilacji:
        print("BLEDY KOMPILACJI:")
        for b in bledy_kompilacji:
            print("  " + b)
    if bledy:
        print("BLEDY SAMOTESTU:")
        for b in bledy:
            print("  " + b)
    if bledy or bledy_kompilacji:
        sys.exit(1)
    print(f"OK {len(PRZYKLADY)}/{len(PRZYKLADY)}")
