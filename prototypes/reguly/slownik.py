"""Słownik słów kluczowych dla zdarzeń drogowych (notatki SOR) i zgłoszeń mieszkańców.

Zasady zapisu wzorców:
- tekst jest wcześniej znormalizowany: małe litery, BEZ polskich znaków (ą→a, ł→l…), więc wzorce piszemy bez ogonków,
- piszemy RDZENIE (np. "hulajnog" łapie hulajnoga/hulajnodze/hulajnogą… – patrz też ODMIANY),
- każdy wzorzec to wyrażenie regularne Pythona, dopasowywane od początku słowa (\b dokleja silnik).
Źródła słów: statystyki policji (nazwy przyczyn i miejsc), opisy straży, notatki syntetyczne, zbiory testowe „różnych autorów”.
"""

# Negacje: jeśli występują w oknie kilku słów PRZED słowem kluczowym (w tym samym fragmencie zdania), fakt jest zaprzeczony.
NEGACJE = [
    r"nie", r"bez", r"brak\w*", r"wyklucz\w*", r"negatywn\w*", r"ani", r"zaprzecz\w*", r"nie stwierdz\w*",
    r"no\b", r"without", r"denies", r"neg\.?",
]
# Słowa, które kończą zasięg negacji (zaczyna się nowa myśl)
KONIEC_NEGACJI = [r"ale", r"jednak", r"natomiast", r"lecz", r"rozpoznano", r"wykonano"]

# --- Czym poruszał się poszkodowany -----------------------------------------------------------
# Kolejność ma znaczenie: pierwszy pasujący wzorzec "silny" wygrywa.
TRYB_SILNY = {  # konstrukcje jednoznaczne: "jazdy na X", "upadek z X", "pasażer X"
    "hulajnoga": [r"(na|z|ze|z e-?|jadac\w* na|jazd\w* na|upad\w* z|spad\w* z) ?(elektryczn\w* )?(e-?)?hulaj\w*",
                  r"(na|z) (e-?)?hulajn\w*", r"hulajnogowicz\w*", r"(fall|fell) (from|off) (an? )?(e-?)?scooter", r"\buto\b"],
    "rower": [r"(na|z|jadac\w* na|jazd\w* na|upad\w* z|spad\w* z) (elektryczn\w* )?rower\w*", r"rowerzyst\w*", r"\browerem\b",
              r"(fall|fell) (from|off) (a )?bike", r"cyclist"],
    "tramwaj": [r"(w|we) tramwaj\w*", r"passenger.{0,25}tram\b", r"(in|on) (a |the )?tram\b", r"pasazer\w* tramwaj\w*", r"(wsiad|wysiad)\w* (do|z) tramwaj\w*", r"w bimbie"],
    "autobus": [r"(w|we) autobus\w*", r"passenger.{0,25}bus\b", r"(in|on) (a |the )?bus\b", r"pasazer\w* autobus\w*", r"(wsiad|wysiad)\w* (do|z) autobus\w*"],
    "motocykl": [r"(na|z) motocykl\w*", r"motocyklist\w*", r"mot\.", r"zderzeni\w* motocykl\w*", r"motorcycl\w*", r"(na|z) skuter\w*", r"(na|z) motor(ze|u)?\b", r"motorower\w*"],
    "samochod": [r"kierowc\w* (samochod\w*|auta|pojazdu)", r"kierujac\w* (samochod\w*|pojazd\w*)", r"(w|we) samochodzie",
                 r"pasazer\w* (samochod\w*|auta|pojazdu)", r"\bmva\b"],
    "inne": [r"rolk\w*", r"deskorolk\w*", r"wozk\w* (inwalidzk|el)\w*", r"segway\w*", r"monocykl\w*", r"hoverboard\w*", r"\(inne\)"],
    "pieszy": [r"jako piesz\w*", r"pieszy\b", r"piesza\b", r"przechodz\w* przez (jezdni|ulic|pasy|przejsci)\w*", r"idac\w*",
               r"pedestrian", r"spacer\w*", r"przechodzien"],
}
TRYB_SLABY = {  # same rzeczowniki – używane, gdy brak konstrukcji silnej
    "hulajnoga": [r"(e-?)?hulaj\w*", r"e-?scooter\w*", r"scooter\w*"],
    "rower": [r"rower\w*", r"bike\b"],
    "tramwaj": [r"tramwaj\w*", r"tramwj\w*", r"bimb\w*"],
    "autobus": [r"autobus\w*"],
    "motocykl": [r"motocykl\w*", r"skuter\w*"],
    "samochod": [r"samochod\w*", r"\bauto\b", r"\bauta\b"],
}

# --- Kto/co było drugą stroną ---------------------------------------------------------------------
DRUGA_STRONA = {
    "samochod": [r"(przez|z|o) (samochod\w*|auto\w*|osobow\w*|kierowc\w*|pojazd\w*|bus\w*|dostawcz\w*|taksowk\w*)",
                 r"(samochod|auto)\w* (potracil|uderzyl|wymusil|zajechal|skrecaj)\w*", r"kierowc\w* (nie|wymus|skrec|otworz)\w*",
                 r"\bmva\b", r"car\b"],
    "tramwaj": [r"(przez|z|o) tramwaj\w*", r"tramwaj\w* (potracil|uderzyl)\w*"],
    "autobus": [r"(przez|z|o) autobus\w*"],
    "rower": [r"(przez|z|ze) (rowerzyst|rower)\w*", r"rowerzyst\w* (potracil|uderzyl|wjechal)\w*"],
    "hulajnoga": [r"(przez|z) (osob\w* na )?hulajn\w*", r"hulajnog\w* (potracil|uderzyl|wjechal)\w*"],
    "pieszy": [r"(z|ze|w) piesz\w*", r"piesz\w* (wtargn|wbiegl|wszedl|wyszedl)\w*"],
    "przeszkoda": [r"(o|w|na) (slupek|slupk\w*|lezac\w* hulajn\w*|hulajnog\w*|porzucon\w*)", r"przeszkod\w*", r"zostawion\w* slup\w*"],
}

# --- Mechanizm ---------------------------------------------------------------------------------------
MECHANIZM = {  # kolejność = priorytet
    "potracenie": [r"potrac\w*", r"potr\.", r"najech\w* na (niego|nia|piesz)\w*", r"hit by", r"struck by"],
    "upadek_w_pojezdzie": [r"fall in (a |the )?(tram|bus)", r"(upad|przewroc|wywroc)\w* (sie )?(w|we) (tramwaj|autobus)\w*", r"(w|we) (tramwaj|autobus)\w* .{0,40}(upad|przewroc)\w*",
                           r"(podczas|przy|w trakcie) (gwaltown\w* )?(hamowan|ruszan)\w*"],
    "zderzenie": [r"zderz\w*", r"kolizj\w*", r"uderzon\w*", r"(uderzyl|uderzyla)\w*", r"collision", r"(uderzyl|wjechal)\w* w (samochod|auto|pojazd|rowerzyst|tramwaj|autobus|drzwi)\w*", r"collision", r"crash\w*"],
    "potkniecie": [r"potkn\w*", r"zahaczy\w* (stop|nog)\w*", r"trip\w*"],
    "upadek": [r"upad\w*", r"przewroc\w*", r"wywroc\w*", r"spad\w*", r"przelecial\w*", r"\bfall\b", r"\bfell\b", r"poslizg\w*", r"skid\w*", r"zjazd\w* z krawezn\w*"],
}

# --- Przyczyny (kody jak w koncepcji v3) -------------------------------------------------------------
PRZYCZYNY = {
    "TOROWISKO": [r"(w|o) (rowek|rowk\w*|szyn\w*|tor\w*)", r"(rowek|rowk\w*) (szyn|tor)\w*", r"szyn\w* tramwaj\w*",
                  r"(kolo|kola|kolko) \w* ?(wpadl|utkwil|zablokowal|uwiezl)\w*", r"wpadl\w* (w|do) (szyn|tor|rowk)\w*", r"torowisk\w*",
                  r"przejazd\w* przez tor\w*", r"\btory\b", r"tram tracks?"],
    "NAWIERZCHNIA": [r"dziur\w*", r"wyrw\w*", r"ubyt\w*", r"nierown\w*", r"wyboj\w*", r"wybo\w*", r"wystaj\w* (kostk|plyt)\w*",
                     r"zapadnie\w*", r"studzien\w*", r"pothole\w*", r"kostk\w* brukow\w*", r"zly stan nawierzchn\w*", r"luzn\w* (kostk|plyt)\w*"],
    "KRAWEZNIK": [r"krawezn\w*", r"kraweznik\w*", r"curb", r"kerb"],
    "SLISKO": [r"slisk\w*", r"oblodz\w*", r"golole\w*", r"\blod\w*", r"poslizg\w*", r"lisci\w*", r"liscie", r"mokr\w* (nawierzchn|jezdn|kostk|plyt|lisc)\w*",
               r"piasek", r"piasku", r"zwir\w*", r"snieg\w*", r"blot\w*", r"icy", r"slippery"],
    "WYMUSZENIE": [r"wymus\w*", r"nie ustapil\w*", r"nieustapien\w*", r"(zajechal|zajechala) drog\w*", r"pierwszenstw\w*", r"failed to yield"],
    "SKRECAJACY_POJAZD": [r"skrecaj\w*", r"skrecil\w*", r"skrecal\w*", r"prawoskret\w*", r"lewoskret\w*", r"turning"],
    "OTWARTE_DRZWI": [r"drzwi", r"dooring", r"otworzyl\w* drzwi"],
    "PREDKOSC": [r"predkos\w*", r"za szybk\w*", r"szybk\w* jazd\w*", r"pedzil\w*", r"rozpedz\w*", r"speeding", r"high speed"],
    "WTARGNIECIE_PIESZEGO": [r"wtargn\w*", r"wbiegl\w*", r"wybiegl\w*", r"(piesz\w*|przechodz\w*) (wszedl|weszla|wyszedl|wyszla)\w*",
                             r"wszedl\w* (na|pod) (drog|ddr|sciezk|jezdni)\w*"],
    "JAZDA_CHODNIKIEM": [r"(po|przez) chodnik\w*", r"chodnikiem", r"jazd\w* (po )?chodnik\w*"],
    "PRZESZKODA": [r"porzuc\w*", r"pozostawion\w*", r"lezac\w* (na chodniku )?hulajn\w*", r"hulajn\w* (lezal|lezac|porzuc|pozostaw)\w*",
                   r"slupek", r"slupk\w*", r"zastawion\w*", r"przeszkod\w*", r"potkn\w* (sie )?o"],
    "HAMOWANIE_KM": [r"gwaltown\w* (hamow|ruszen|ruszy|zahamow)\w*", r"szarpn\w*", r"(motorniczy|kierowca autobusu) (gwaltown|ostro)\w*",
                     r"(hamowan|ruszan)\w* (tramwaj|autobus)\w*", r"sudden brak\w*"],
    "ZLE_OSWIETLENIE": [r"(brak|slab\w*|zl\w*|nie dzialal\w*) oswietl\w*", r"nieoswietl\w*", r"ciemn\w* (ulic|przejsci|odcin|sciezk|alej)\w*",
                        r"zgaszon\w* latarn\w*", r"nie swiecil\w* latarn\w*", r"poorly lit"],
    "CZERWONE_SWIATLO": [r"(na|przy) czerwon\w*", r"czerwon\w* swiatl\w*", r"red light"],
    "OGRANICZONA_WIDOCZNOSC": [r"zaslan\w*", r"nie (zauwazyl|widzial)\w*", r"ograniczon\w* widoczn\w*", r"zza (autobus|samochod|auta|krzak|zaparkowan|tramwaj)\w*",
                               r"krzak\w*", r"martw\w* pol\w*", r"oslepi\w*"],
    "NIEUWAGA": [r"telefon\w*", r"komork\w*", r"sluchawk\w*", r"sms\w*", r"zapatrz\w*", r"nieuwag\w*", r"rozkojarz\w*", r"phone"],
}

# --- Typ miejsca (kolejność = priorytet) -----------------------------------------------------------
TYP_MIEJSCA = {
    "rondo": [r"rond\w*", r"roundabout"],
    "skrzyzowanie": [r"skrzyzow\w*", r"skrzyzaw\w*", r"krzyzowk\w*", r"intersection"],
    "przejscie": [r"przej(sci\w*|\.) (dla pieszych|na pasach)", r"przej\. dla piesz", r"na pasach", r"\bpasy\b", r"zebr\w*", r"crosswalk", r"przejsciu\b"],
    "przystanek": [r"przystan\w*", r"peron\w*"],
    "droga_rowerowa": [r"drog\w* rowerow\w*", r"sciezk\w* rowerow\w*", r"\bddr\b", r"pas\w* rowerow\w*", r"przejazd\w* (dla )?rowerzyst\w*", r"bike lane"],
    "torowisko": [r"torowisk\w*", r"\btory\b", r"\btorach\b", r"szyn\w*"],
    "chodnik": [r"chodnik\w*", r"sidewalk"],
    "jezdnia": [r"jezdni\w*", r"na ulicy"],
}

WARUNKI = {
    "ciemno": [r"ciemn\w*", r"po zmroku", r"w nocy", r"noca", r"nocn\w*", r"brak oswietl\w*", r"at night", r"dark"],
    "deszcz": [r"deszcz\w*", r"padal\w*", r"ulew\w*", r"mokr\w*", r"rain\w*"],
    "slisko": [r"slisk\w*", r"oblodz\w*", r"golole\w*", r"\blod\w*", r"snieg\w*", r"ice", r"icy"],
}

KASK_TAK = [r"(w|we) kask\w*", r"mial\w* (zalozon\w* )?kask\w*", r"kask (zalozony|tak|\+)", r"helmet (on|worn)", r"z kaskiem"]
KASK_NIE = [r"bez kask\w*", r"kask\w* nie", r"nie mial\w* kask\w*", r"kask (nie|-|brak)\b", r"no helmet", r"without helmet"]
ALKOHOL_TAK = [r"alkohol\w*", r"nietrzezw\w*", r"pod wplywem", r"promil\w*", r"upojeni\w*", r"won alkohol\w*", r"\betoh\b", r"zapach alkohol\w*"]

# --- Ciężkość -----------------------------------------------------------------------------------------
CIEZKI = [r"przyjet\w* na oddzial\w*", r"(skierowan|przekazan)\w* na oddzial\w*", r"hospitaliz\w*", r"operac\w*", r"zabieg\w* operac\w*",
          r"\boit\b", r"intensywn\w* terapi\w*", r"utrat\w* przytomn\w*", r"\bloc\b", r"nieprzytomn\w*", r"krwiak\w* (wewnatrz|podtward|nadtward)\w*",
          r"zlaman\w* (miednic|kregos|kosci udow|szyjki)\w*", r"wstrzas\w*", r"admitted", r"surgery"]
SREDNI = [r"zlaman\w*", r"zlam\.", r"\bzlam\b", r"fractur\w*", r"\bfx\b", r"zwichni\w*", r"luxat\w*", r"peknieci\w* kosc\w*"]
LEKKI = [r"stluczen\w*", r"otarci\w*", r"\bran\w*", r"contusio", r"siniak\w*", r"bol\w*", r"skreceni\w*", r"distorsio", r"powierzchown\w*", r"zadrapan\w*"]

# --- Zgłoszenia mieszkańców ------------------------------------------------------------------------------
# Słowa, które same z siebie wskazują temat NIEtransportowy (przeważają, jeśli nie ma kodu problemu transportowego)
NIETRANSPORT = [r"smiec\w*", r"odpad\w*", r"kosz\w*", r"kontener\w*", r"graffiti", r"bazgrol\w*", r"\bpsy\b", r"\bpies\w*", r"psa\b", r"kot\w*",
                r"halas\w*", r"impre\w*", r"muzyk\w*", r"glosn\w*", r"wysypisk\w*", r"szczur\w*", r"golab\w*", r"bezdomn\w*", r"trawnik\w* (nieskoszon|zaniedb)\w*",
                r"nieskoszon\w*", r"plac\w* zabaw", r"lawk\w*", r"fontann\w*", r"dzik\w*", r"komar\w*", r"zapach\w*", r"smrod\w*", r"odor\w*"]

PROBLEMY = {  # kod: (typ, wzorce) – kolejność = priorytet (bardziej szczegółowe wyżej). W zgłoszeniach NIE stosujemy negacji ("nie działa" to problem!)
    "SYGNALIZACJA_AWARIA": ("usterka", [r"(sygnaliz|swiatl|sygnal|sygnalizator)\w*.{0,60}(nie dziala|nie dzial|migaj|miga\b|nie zapala|nie wykrywa|zepsut|awari|wylaczon|nie swiec)\w*",
                                        r"(nie dziala|zepsut\w*|awari\w*) .{0,15}(sygnaliz|swiatl|sygnalizator)\w*", r"przycisk\w*.{0,30}nie dziala\w*", r"migaj\w* na zolto"]),
    "KROTKIE_ZIELONE": ("zagrozenie", [r"(krotk|za krotk)\w* (zielon|swiatl)\w*", r"zielon\w*.{0,30}(krotk|sekund)\w*", r"nie zdaz\w*"]),
    "PORZUCONA_HULAJNOGA": ("zagrozenie", [r"hulaj\w*.{0,40}(porzuc|lez|rozrzuc|pozostaw|zostawi|tarasuj|blokuj|poprzewrac|walaj)\w*",
                                           r"(porzuc|lezac|rozrzuc|pozostawion|poprzewracan|walaj)\w*.{0,25}hulaj\w*"]),
    "ZASTAWIONY_CHODNIK": ("zagrozenie", [r"(parkuj|zaparkowa|zastawi|blokuj|stoj)\w*.{0,40}(chodnik|ddr|drog\w* rowerow|przejsci|pasach|zakaz)\w*",
                                          r"(chodnik|ddr|drog\w* rowerow)\w*.{0,25}(zastawion|zablokowan|zaparkowan)\w*", r"(auta|aut|samochody|samochodow)\w* (na|po) chodnik\w*",
                                          r"wozek nie przejdzie"]),
    "NAWIERZCHNIA_ROWEROWA": ("usterka", [r"(ddr|drog\w* rowerow\w*|sciezk\w*( rowerow\w*)?)\b.{0,80}(nierown|dziur|korzen|wybo|kostk|urywa|konczy|ciaglos|zniszcz|pofaldow|popekan|przesuwaj|zanika)\w*",
                                          r"(korzen|wybrzuszen)\w*.{0,30}(ddr|rowerow|sciezk)\w*", r"(urywa|konczy|zanika)\w* sie (droga|sciezka|ddr)\w*", r"brak\w* ciaglosci"]),
    "TOROWISKO": ("usterka", [r"(szyn|tor)\w*.{0,40}(wystaj|kolein|dziur|szczelin|rowek|uszkodz|zapad|skacze)\w*", r"(wystaj|kolein|szczelin)\w*.{0,40}(szyn|tor)\w*",
                              r"przejazd\w* przez tor\w*", r"(kola|kolo)\b.{0,30}(wpada|wpadl|klinuj)\w*.{0,20}(szyn|tor|rowk)\w*", r"(rowek|rowki) (szyn|tor)\w*", r"kolein\w*"]),
    "OSWIETLENIE": ("usterka", [r"(nie swieci|nie dziala|zgaszon|zepsut|zgasl)\w*.{0,25}(latarn|lamp|oswietl)\w*", r"(latarn|lamp|oswietlen)\w*.{0,40}(nie swieci|swiecic|nie dziala|zgaszon|zgasl|zepsut|miga|brak)\w*",
                                r"brak\w* oswietl\w*", r"(przejsci|ulic|sciezk|przystan|pasy)\w*.{0,30}\bciemn\w*", r"\bciemn\w*.{0,25}(przejsci|ulic|sciezk|przystan|pasy)\w*", r"egipskie ciemnosci"]),
    "SLISKO": ("usterka", [r"(nie)?odsniez\w*", r"oblodz\w*", r"slisk\w*", r"golole\w*", r"lodowisk\w*", r"\blod\b", r"slizga\w*", r"posypa\w*",
                           r"zalegaj\w* (snieg|lisc|bloto)\w*", r"(snieg|lisc|piasek|zwir)\w*.{0,20}(na chodniku|na ddr|na drodze rowerow|na sciezce)\w*"]),
    "BRAK_PRZEJSCIA": ("zagrozenie", [r"(brak|nie ma|bez|zrobi\w*|wyznacz\w*|potrzeb\w*|przyda\w*|postawi\w*|namalow\w*)\b.{0,25}(przejsci|pasy|pasow)\w*", r"przechodz\w* na dziko",
                                      r"w miejscu bez przejsci\w*", r"przebiegaj\w* przez (jezdni|ulic|dwa pasy|pasy ruchu)\w*"]),
    "NIEBEZPIECZNE_PRZEJSCIE": ("zagrozenie", [r"niebezpieczn\w* przejsci\w*", r"(przejsci|przjesc|pasach|pasy)\w*.{0,90}(skrecaj|nie zatrzym|wpadaj|leca|potrac|niebezpieczn|zginie|masakr|pulapk|zlym miejscu|nie widz)\w*"]),
    "WIDOCZNOSC": ("zagrozenie", [r"(zaslan|zaslaniaj|ogranicz)\w*.{0,30}(widocz|przejsci|wyjazd|skrzyzow|kierowc)\w*", r"nie widac", r"nic nie widac",
                                  r"widocznosc\w*", r"krzak\w*.{0,40}(zaslan|wystaj|ogranicz|wysok|przejsci|jezdni)\w*", r"martw\w* pol\w*"]),
    "PREDKOSC": ("zagrozenie", [r"predkos\w*", r"(pedza|pedzi|zapierdala|zasuwaj|szaleja|wyscig|leca|lecą)\w*", r"za szybk\w*", r"piraci drogow\w*", r"km/h", r"\d+ ?km",
                                r"nikt nie zwalnia", r"przyspiesz\w*", r"(brak|potrzeb\w*|postawi\w*) .{0,15}(progow|progu|garb|fotoradar)\w*", r"rajd\w*"]),
    "PRZYSTANEK": ("usterka", [r"przystan\w*.{0,50}(brak|nie ma|zniszcz|rozbit|ciemn|wiat|peron|niebezpiecz|blot|kaluz|wysok)\w*",
                               r"(brak|rozbit|zniszczon)\w* wiat\w*", r"peron\w*.{0,25}(za wasko|wask|niski|wysok|zniszcz|brak)\w*",
                               r"(wsiadan|wysiadan)\w*.{0,30}(niebezpiecz|jezdni|ulic)\w*"]),
    "ZNAK": ("usterka", [r"znak\w*", r"oznakowan\w*", r"tabliczk\w*", r"malowan\w* (pasow|linii)\w*", r"wytart\w* (pasy|linie|oznakow)\w*"]),
    "KRAWEZNIK": ("zagrozenie", [r"krawezn\w*", r"obnizen\w*"]),
    "DZIURA": ("usterka", [r"dziur\w*", r"wyrw\w*", r"ubyt\w*", r"wyboj\w*", r"zapadl\w*", r"zapadnie\w*", r"studzien\w*", r"pothole\w*",
                           r"(luzn|ruszaj|wystaj)\w* (kostk|plyt)\w*", r"(kostk|plyt)\w*.{0,15}(luzn|rusza|wystaj|zapad)\w*"]),
}

# Słowa wskazujące tryb w zgłoszeniu
TRYB_ZGLOSZENIA = {
    "komunikacja_miejska": [r"tramwaj\w*", r"autobus\w*", r"przystan\w*", r"bimb\w*", r"mpk", r"ztm", r"peron\w*", r"motorni\w*", r"torowisk\w*", r"szyn\w*"],
    "rower": [r"rower\w*", r"\bddr\b", r"drog\w* rowerow\w*", r"sciezk\w* rowerow\w*"],
    "hulajnoga": [r"hulaj\w*"],
    "pieszy": [r"piesz\w*", r"przejsci\w*", r"chodnik\w*", r"pasy\b", r"pasach", r"wozk\w*", r"dzieci\w* (do szkoly|przechodz)\w*", r"senior\w*"],
    "samochod": [r"kierowc\w*", r"samochod\w*", r"\baut\w*", r"jezdni\w*", r"parkuj\w*"],
}
PILNE = [r"pilne", r"natychmiast", r"niebezpieczn\w*", r"zagraz\w*", r"(ktos|ktoras) (zginie|sie zabije|wpadnie)", r"prawie (potrac|wpadl|przewroc)\w*",
         r"wypadek", r"potrac\w*", r"!!!", r"zycie", r"dzieci\w*", r"sygnaliz\w* nie dziala\w*", r"zapadl\w*"]
