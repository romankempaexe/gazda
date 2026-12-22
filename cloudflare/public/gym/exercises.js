// GYM – databáza cvikov (spoločná pre server aj prehliadač, ES modul).
//
// Výber cvikov, zaradenie a ilustrácie začiatku a konca pohybu (public/gym/img/<id>-0.webp, -1.webp):
// Exercise data by RepDB (https://repdb.co) – bezplatná licencia na použitie v aplikácii s uvedením zdroja.
// Slovenské názvy a postupy sú vlastné. Nový cvik = riadok nižšie + obrázky.

/** Svalové skupiny celotelového tréningu. */
export const SLOTS = {
  quads: 'Stehná',
  hinge: 'Zadok a zadné stehná',
  chest: 'Prsia',
  back: 'Chrbát',
  shoulders: 'Ramená',
  biceps: 'Biceps',
  triceps: 'Triceps',
  calves: 'Lýtka',
  core: 'Brucho a stred tela',
};

/** Vybavenie: čo mám k dispozícii → ktoré cviky sa môžu vybrať. */
export const EQUIPMENT = { gym: 'Celý gym', dumbbell: 'Jednoručky a lavica', body: 'Len vlastná váha' };

// id | anglický názov | slovenský názov | vybavenie | náročnosť 1–3 | príznaky (s = na čas, u = na každú stranu) | postup (kroky „;“) | na čo pozor
const DATA = {
  quads: `
squat|Barbell Back Squat|Drep s veľkou činkou|gym|2||Činku si polož na trapézy a postav sa na šírku ramien.;Spevni brucho a klesaj, kým sú stehná rovnobežne so zemou.;Zatlač cez celé chodidlá a vystri sa.|Kolená smerujú za špičkami, hrudník drž hore.
front-squat|Front Squat|Predný drep|gym|3||Činku drž vpredu na ramenách, lakte vysoko.;Klesaj rovno dole so vzpriameným trupom.;Zatlač cez päty a vystri sa.|Keď lakte padajú, zober menej váhy.
leg-press|Leg Press|Tlak nohami na stroji|gym|1||Sadni si, chodidlá na šírku ramien do stredu plošiny.;Spúšťaj plošinu, kým sú kolená asi v pravom uhle.;Vytlač ju späť, kolená úplne nezamykaj.|Spodný chrbát a zadok ostávajú na opierke.
hack-squat|Hack Squat|Hacken drep na stroji|gym|2||Chrbát a ramená opri o stroj, chodidlá na šírku ramien.;Pomaly klesaj do drepu.;Vytlač sa hore cez celé chodidlá.|Chrbát drž celý čas na opierke.
smith-machine-squat|Smith Machine Squat|Drep na Smithovom stroji|gym|1||Postav sa pod tyč, polož si ju na trapézy a odisti ju.;Klesaj, kým sú stehná rovnobežne so zemou.;Zatlač cez päty a vystri sa.|Chodidlá môžu byť mierne pred tyčou.
leg-extension|Leg Extension|Predkopávanie na stroji|gym|1||Sadni si, valec nastav tesne nad členky.;Vystri nohy a na sekundu zatni stehná.;Pomaly spúšťaj späť.|Nešvihaj, zadok ostáva na sedadle.
db-goblet-squat|Dumbbell Goblet Squat|Goblet drep s jednoručkou|dumbbell|1||Jednoručku drž zvislo pred hrudníkom oboma rukami.;Klesaj medzi kolená, lakte smerujú dovnútra kolien.;Zatlač cez päty a vystri sa.|Chrbát rovný, päty na zemi.
dumbbell-split-squat|Dumbbell Split Squat|Drep v rozkročení s jednoručkami|dumbbell|2|u|Urob dlhší krok dopredu, jednoručky pri tele.;Klesaj rovno dole, zadné koleno skoro k zemi.;Zatlač cez prednú pätu a vystri sa.|Nohy ostávajú na mieste, trup je vzpriamený.
bulgarian-split-squat|Bulgarian Split Squat|Bulharský drep|dumbbell|2|u|Zadnú nohu polož priehlavkom na lavicu, jednoručky pri tele.;Klesaj, kým je predné stehno rovnobežne so zemou.;Zatlač cez prednú pätu hore.|Váha je na prednej nohe, zadná len drží rovnováhu.
db-lunge|Dumbbell Lunge|Výpady s jednoručkami|dumbbell|2|u|Postav sa vzpriamene, jednoručky pri tele.;Vykroč dopredu a klesni, kým sú obe kolená v pravom uhle.;Odraz sa prednou nohou späť.|Koleno nech nepadá dovnútra.
db-sumo-squat|Dumbbell Sumo Squat|Sumo drep s jednoručkou|dumbbell|1||Postav sa široko, špičky von, jednoručku drž medzi nohami.;Klesaj rovno dole.;Zatlač cez päty a hore zatni zadok.|Kolená tlač von za špičkami.
bodyweight-squat|Bodyweight Squat|Drep s vlastnou váhou|body|1||Postav sa na šírku ramien, ruky predpaž.;Klesaj, akoby si si sadal na stoličku.;Zatlač cez päty a vystri sa.|Päty ostávajú na zemi, chrbát rovný.
bodyweight-reverse-lunge|Bodyweight Reverse Lunge|Výpady vzad|body|1|u|Postav sa vzpriamene.;Urob krok dozadu a zníž zadné koleno skoro k zemi.;Zatlač cez prednú pätu a vráť sa.|Trup drž rovno, neponáhľaj sa.
walking-lunge|Walking Lunge|Výpady v chôdzi|body|2|u|Vykroč dopredu a klesni do výpadu.;Zatlač cez prednú pätu.;Zadnou nohou plynule vykroč do ďalšieho výpadu.|Kroky rob dosť dlhé, trup vzpriamený.
step-ups|Step-Ups|Výstupy na lavicu|body|1|u|Celé chodidlo polož na pevnú lavicu alebo debnu.;Zatlač cez pätu a vystúp hore.;Pomaly zostúp tou istou nohou.|Neodrážaj sa spodnou nohou.`,
  hinge: `
deadlift|Barbell Deadlift|Mŕtvy ťah|gym|2||Postav sa k činke, tyč je nad stredom chodidiel.;Chyť ju, vyrovnaj chrbát a spevni brucho.;Zatlač nohami do zeme a vystri sa, činka ide tesne pri tele.|Chrbát nikdy nezaguľacuj, radšej uber váhu.
romanian-deadlift|Romanian Deadlift|Rumunský mŕtvy ťah|gym|2||Stoj vzpriamene s činkou pri stehnách, kolená mierne pokrč.;Tlač zadok dozadu a spúšťaj činku tesne popri nohách.;Keď cítiš ťah v zadných stehnách, vystri boky.|Pohyb je v bokoch, nie v chrbte.
hip-thrust|Barbell Hip Thrust|Hip thrust s činkou|gym|2||Lopatky opri o lavicu, činku si polož na boky (s podložkou).;Zatlač cez päty a zdvihni boky, kým je telo rovné.;Hore zatni zadok a pomaly klesaj.|Bradu drž pri hrudi, neprehýbaj sa v krížoch.
leg-curl|Lying Leg Curl|Zakopávanie ležmo na stroji|gym|1||Ľahni si na brucho, valec je tesne nad pätami.;Pritiahni päty k zadku.;Pomaly spúšťaj späť.|Boky netlač hore od lavice.
seated-leg-curl|Seated Leg Curl|Zakopávanie v sede na stroji|gym|1||Sadni si, stehná zafixuj, valec je nad pätami.;Stlač valec dole a dozadu.;Pomaly sa vráť takmer do vystretia.|Spúšťaj pomalšie, než dvíhaš.
cable-pull-through|Cable Pull-Through|Preťah kladky medzi nohami|gym|1||Postav sa chrbtom ku spodnej kladke, lano drž medzi nohami.;Tlač zadok dozadu, chrbát je rovný.;Vystri boky a zatni zadok.|Neťahaj rukami, pracujú boky.
kettlebell-swing|Kettlebell Swing|Švih s kettlebellom|gym|2||V miernom predklone hoď kettlebell dozadu medzi nohy.;Prudko vystri boky, kettlebell vyletí do výšky hrudníka.;Nechaj ho spadnúť späť a plynule pokračuj.|Silu dávajú boky, ruky len držia.
dumbbell-romanian-deadlift|Dumbbell Romanian Deadlift|Rumunský mŕtvy ťah s jednoručkami|dumbbell|1||Jednoručky drž pred stehnami, kolená mierne pokrč.;Tlač zadok dozadu a spúšťaj jednoručky popri nohách.;Vystri boky a zatni zadok.|Chrbát je celý čas rovný.
single-leg-romanian-deadlift|Single-Leg Dumbbell Romanian Deadlift|Rumunský mŕtvy ťah na jednej nohe|dumbbell|2|u|Stoj na jednej nohe, jednoručky pred stehnami.;Predkláňaj sa a druhú nohu vystieraj dozadu.;Zatlač cez pätu a vráť sa hore.|Boky drž rovno, nevytáčaj ich do strany.
dumbbell-hip-thrust|Dumbbell Hip Thrust|Hip thrust s jednoručkou|dumbbell|1||Lopatky opri o lavicu, jednoručku si polož na boky.;Zatlač cez päty a zdvihni boky do roviny.;Hore zatni zadok a pomaly klesaj.|Neprehýbaj sa v krížoch.
glute-bridge|Glute Bridge|Mostík|body|1||Ľahni si na chrbát, kolená pokrč, chodidlá na zemi.;Zatlač cez päty a zdvihni boky.;Hore zatni zadok a pomaly klesaj.|Telo je od ramien po kolená v jednej línii.
single-leg-glute-bridge|Single-Leg Glute Bridge|Mostík na jednej nohe|body|2|u|Ľahni si na chrbát, jednu nohu vystri do vzduchu.;Zatlač cez pätu druhej nohy a zdvihni boky.;Pomaly klesaj.|Boky drž v rovine.
glute-kickback|Glute Kickback|Zanožovanie na štyroch|body|1|u|Kľakni si na štyri, ruky pod ramenami.;Pokrčenú nohu tlač pätou k stropu.;Zatni zadok a pomaly spusti.|Neprehýbaj sa v krížoch.`,
  chest: `
bench-press|Barbell Bench Press|Tlak s činkou na lavici (bench press)|gym|2||Ľahni si, lopatky stiahni k sebe, činku chyť širšie než ramená.;Spúšťaj ju na stred hrudníka.;Vytlač ju hore nad ramená.|Pri ťažkej váhe cvič s istením.
chest-press-machine|Machine Chest Press|Tlak na hrudník na stroji|gym|1||Sadlo nastav tak, aby boli rukoväte vo výške hrudníka.;Vytlač rukoväte pred seba.;Pomaly sa vráť.|Chrbát a hlava ostávajú na opierke.
pec-deck|Pec Deck|Rozpažovanie na stroji (pec deck)|gym|1||Sadni si, chrbát na opierku, lakte mierne pokrč.;Pritiahni ramená stroja pred hrudník.;Na sekundu zatni prsia a pomaly sa vráť.|Ramená nedvíhaj k ušiam.
cable-fly|Cable Fly|Sťahovanie protismerných kladiek|gym|2||Postav sa medzi kladky, urob malý krok dopredu.;Oblúkom stiahni rukoväte pred telo.;Pomaly sa vráť, kým cítiš natiahnutie v prsiach.|Lakte ostávajú mierne pokrčené.
dips|Dips|Kľuky na bradlách|gym|3||Vzoprí sa na bradlách, trup mierne predkloň.;Klesaj, kým sú lakte asi v pravom uhle.;Vytlač sa hore.|Pri bolesti ramien cvik vynechaj.
db-bench-press|Dumbbell Bench Press|Tlak s jednoručkami na lavici|dumbbell|1||Ľahni si, jednoručky drž pri hrudníku.;Vytlač ich hore nad ramená.;Pomaly spúšťaj, lakte asi 45° od tela.|Lopatky drž stiahnuté na lavici.
incline-db-press|Incline Dumbbell Press|Tlak s jednoručkami na šikmej lavici|dumbbell|1||Lavicu nastav na 30–45°.;Vytlač jednoručky hore nad hornú časť hrudníka.;Pomaly spúšťaj k ramenám.|Neprehýbaj sa v krížoch.
db-fly|Dumbbell Fly|Rozpažovanie s jednoručkami|dumbbell|2||Ľahni si, jednoručky drž nad hrudníkom, lakte mierne pokrč.;Oblúkom spúšťaj ruky do strán.;Rovnakým oblúkom sa vráť hore.|Zober ľahšiu váhu, neklesaj pod úroveň lavice.
dumbbell-floor-press|Dumbbell Floor Press|Tlak s jednoručkami na zemi|dumbbell|1||Ľahni si na zem, kolená pokrč, jednoručky nad hrudníkom.;Spúšťaj, kým sa ramená dotknú zeme.;Vytlač hore.|Lakťami neudieraj o zem.
push-up|Push-Up|Kľuky|body|1||Vzpor ležmo, ruky trochu širšie než ramená.;Klesaj, kým je hrudník tesne nad zemou.;Vytlač sa hore.|Telo je rovné ako doska, boky neprepadajú.
knee-push-ups|Knee Push-Ups|Kľuky na kolenách|body|1||Vzpor na kolenách, ruky trochu širšie než ramená.;Klesaj hrudníkom k zemi.;Vytlač sa hore.|Od kolien po hlavu drž telo rovno.
wide-grip-push-ups|Wide-Grip Push-Ups|Široké kľuky|body|2||Ruky polož výrazne širšie než ramená.;Klesaj hrudníkom k zemi.;Vytlač sa hore.|Brucho je spevnené, krk v predĺžení chrbta.
decline-push-up|Decline Push-Up|Kľuky s nohami na lavici|body|2||Nohy polož na lavicu, ruky na zem.;Klesaj hrudníkom k zemi.;Vytlač sa hore.|Boky nenechaj prepadnúť.
incline-push-ups|Incline Push-Ups|Kľuky s rukami na lavici|body|1||Ruky polož na pevnú lavicu, telo je rovné.;Klesaj hrudníkom k lavici.;Vytlač sa späť.|Čím vyššia opora, tým ľahší cvik.`,
  back: `
lat-pulldown|Lat Pulldown|Sťahovanie hornej kladky|gym|1||Stehná zafixuj pod valce, tyč chyť širšie než ramená.;Stiahni tyč k hornej časti hrudníka.;Pomaly ju pusti hore.|Ťahaj lakťami dole, nezakláňaj sa.
seated-cable-row|Seated Cable Row|Príťahy spodnej kladky v sede|gym|1||Sadni si, kolená mierne pokrč, chrbát rovný.;Pritiahni rukoväť k bruchu a stiahni lopatky.;Pomaly vystri ruky.|Trupom nekývaj.
barbell-row|Bent-Over Barbell Row|Príťahy činky v predklone|gym|2||Predkloň sa s rovným chrbtom, činka visí pod ramenami.;Pritiahni ju k bruchu a stiahni lopatky.;Pomaly spúšťaj.|Spevni brucho, chrbát nezaguľacuj.
pull-up|Pull-Up|Zhyby nadhmatom|gym|3||Zaves sa na hrazdu, dlane od seba.;Pritiahni sa, kým je brada nad hrazdou.;Pomaly sa spusti do visu.|Nekopaj nohami.
chin-ups|Chin-Ups|Zhyby podhmatom|gym|3||Zaves sa na hrazdu, dlane k sebe.;Pritiahni sa bradou nad hrazdu.;Pomaly sa spusti.|Najprv stiahni lopatky, potom ťahaj rukami.
assisted-pull-ups|Assisted Pull-Ups|Zhyby s dopomocou stroja|gym|1||Nastav protiváhu a kolenami sa opri o plošinu.;Pritiahni sa bradou nad rukoväte.;Pomaly sa spusti.|Čím väčšia nastavená váha, tým ľahší cvik.
chest-supported-machine-row|Chest-Supported Machine Row|Príťahy na stroji s oporou hrudníka|gym|1||Hrudník opri o opierku a chyť rukoväte.;Ťahaj lakte dozadu a stiahni lopatky.;Pomaly vystri ruky.|Hrudník neodlepuj od opierky.
straight-arm-pulldown|Straight-Arm Pulldown|Sťahovanie kladky vystretými rukami|gym|2||Postav sa k hornej kladke, ruky takmer vystreté.;Stiahni tyč oblúkom k stehnám.;Pomaly sa vráť.|Lakte nekrč, pracuje chrbát.
t-bar-row|T-Bar Row|Príťahy T-tyče|gym|2||Predkloň sa nad tyč, chrbát je rovný.;Pritiahni ju k hrudníku.;Pomaly spúšťaj.|Nedvíhaj trup pri každom opakovaní.
inverted-row|Inverted Row|Príťahy pod hrazdou|gym|2||Zaves sa pod nízku tyč, telo rovné, päty na zemi.;Pritiahni hrudník k tyči.;Pomaly sa spusti.|Boky nenechaj prepadnúť.
back-extension|Back Extension|Zdvíhanie trupu na rímskej lavici|gym|1||Opri boky o lavicu, členky zafixuj.;Predkloň sa s rovným chrbtom.;Zdvihni trup, kým je telo v rovine.|Hore sa nezakláňaj.
single-arm-db-row|Single-Arm Dumbbell Row|Príťah jednoručky v opore o lavicu|dumbbell|1|u|Kolenom a rukou sa opri o lavicu, chrbát je rovný.;Pritiahni jednoručku k boku.;Pomaly spúšťaj.|Lakeť ide popri tele, trup nevytáčaj.
bent-over-db-row|Bent-Over Dumbbell Row|Príťahy jednoručiek v predklone|dumbbell|2||Predkloň sa s rovným chrbtom, jednoručky pod ramenami.;Pritiahni ich k bokom a stiahni lopatky.;Pomaly spúšťaj.|Brucho je spevnené.
chest-supported-db-row|Chest-Supported Dumbbell Row|Príťahy jednoručiek na šikmej lavici|dumbbell|1||Ľahni si hrudníkom na šikmú lavicu, jednoručky visia.;Pritiahni ich k bokom.;Pomaly spúšťaj.|Hrudník ostáva na lavici.
superman|Superman|Superman|body|1||Ľahni si na brucho, ruky vystri pred seba.;Naraz zdvihni ruky, hrudník a nohy.;Na 2 sekundy vydrž a pomaly polož.|Pozeraj sa do zeme, krk nezakláňaj.
bodyweight-good-morning|Bodyweight Good Morning|Predklony s rovným chrbtom|body|1||Postav sa na šírku bokov, ruky za hlavu.;Tlač zadok dozadu a predkloň sa s rovným chrbtom.;Vystri boky a vráť sa.|Kolená mierne pokrč, chrbát nezaguľacuj.`,
  shoulders: `
ohp|Overhead Press|Tlak s činkou nad hlavu|gym|2||Činku drž pri kľúčnych kostiach.;Vytlač ju rovno nad hlavu.;Pomaly spúšťaj k ramenám.|Zatni zadok a brucho, nezakláňaj sa.
machine-shoulder-press|Machine Shoulder Press|Tlak na ramená na stroji|gym|1||Sadni si, rukoväte sú vo výške ramien.;Vytlač ich nad hlavu.;Pomaly spúšťaj.|Chrbát drž na opierke.
cable-lateral-raise|Cable Lateral Raise|Upažovanie na kladke|gym|2|u|Postav sa bokom ku spodnej kladke.;Upaž ruku do výšky ramena.;Pomaly spúšťaj.|Telom sa neodkláňaj.
face-pull|Face Pull|Príťah lana k tvári (face pull)|gym|1||Lano nastav do výšky tváre, drž ho oboma rukami.;Pritiahni ho k tvári, lakte idú do strán.;Pomaly vystri ruky.|Zober ľahšiu váhu a stiahni lopatky.
machine-reverse-fly|Machine Reverse Fly|Zapažovanie na stroji|gym|1||Sadni si hrudníkom k opierke, chyť rukoväte pred sebou.;Rozpaž dozadu do roviny ramien.;Pomaly sa vráť.|Ramená nedvíhaj k ušiam.
seated-db-press|Seated Dumbbell Shoulder Press|Tlak s jednoručkami nad hlavu v sede|dumbbell|1||Sadni si s oporou chrbta, jednoručky pri ramenách.;Vytlač ich nad hlavu.;Pomaly spúšťaj.|Neprehýbaj sa v krížoch.
arnold-press|Arnold Press|Arnoldov tlak|dumbbell|2||Jednoručky drž pred ramenami, dlane k sebe.;Tlač hore a pritom vytáčaj dlane dopredu.;Rovnakou cestou sa vráť.|Pohyb je plynulý, bez švihu.
lateral-raise|Dumbbell Lateral Raise|Upažovanie s jednoručkami|dumbbell|1||Jednoručky drž pri tele, lakte mierne pokrč.;Upaž do výšky ramien.;Pomaly spúšťaj.|Nešvihaj, radšej menšia váha.
rear-delt-fly|Rear Delt Fly|Zapažovanie v predklone|dumbbell|1||Predkloň sa s rovným chrbtom, jednoručky visia.;Zdvihni ruky do strán, stiahni lopatky.;Pomaly spúšťaj.|Lakte sú mierne pokrčené.
dumbbell-front-raise|Dumbbell Front Raise|Predpažovanie s jednoručkami|dumbbell|1||Jednoručky drž pred stehnami.;Predpaž do výšky ramien.;Pomaly spúšťaj.|Trupom si nepomáhaj.
pike-push-ups|Pike Push-Ups|Kľuky so zdvihnutými bokmi|body|2||Zo vzporu zdvihni boky vysoko, telo tvorí obrátené V.;Klesaj hlavou k zemi medzi ruky.;Vytlač sa hore.|Boky ostávajú vysoko.
bodyweight-lateral-raise|Bodyweight Lateral Raise|Upažovanie bez záťaže|body|1||Postav sa vzpriamene, ruky pri tele.;Upaž do výšky ramien a na chvíľu vydrž.;Pomaly spúšťaj.|Cvič pomaly, svaly drž stále napnuté.
bodyweight-overhead-press|Bodyweight Overhead Press|Tlak nad hlavu bez záťaže|body|1||Ruky v pästiach drž pri ramenách.;Vytlač ich nad hlavu.;Pomaly spúšťaj.|Rebrá drž dole, brucho spevnené.
downward-dog-to-plank|Downward Dog to Plank|Prechod zo strechy do dosky|body|1||Začni v streche: boky vysoko, ruky na šírku ramien.;Prenes váhu dopredu do dosky a chvíľu vydrž.;Odtlač sa rukami späť do strechy.|V doske nenechaj prepadnúť boky.`,
  biceps: `
barbell-curl|Barbell Curl|Bicepsový zdvih s činkou|gym|1||Činku drž podhmatom na šírku ramien.;Zdvihni ju k ramenám.;Pomaly spúšťaj.|Lakte drž pri tele, nekývaj sa.
ez-bar-curl|EZ-Bar Curl|Bicepsový zdvih s EZ činkou|gym|1||EZ činku chyť podhmatom za zalomené časti.;Zdvihni ju k ramenám.;Pomaly spúšťaj.|Lakte ostávajú na mieste.
cable-curl|Cable Curl|Bicepsový zdvih na kladke|gym|1||Postav sa ku spodnej kladke, tyč drž podhmatom.;Pritiahni ju k ramenám.;Pomaly spúšťaj.|Trup je celý čas v pokoji.
machine-bicep-curl|Machine Bicep Curl|Bicepsový zdvih na stroji|gym|1||Ramená polož na opierku a chyť rukoväte.;Pritiahni ich k ramenám.;Pomaly spúšťaj.|Ruky dole úplne neprepni.
bicep-curl|Dumbbell Bicep Curl|Bicepsový zdvih s jednoručkami|dumbbell|1||Jednoručky drž pri tele, dlane dopredu.;Zdvihni ich k ramenám.;Pomaly spúšťaj.|Lakte drž pri tele.
hammer-curl|Hammer Curl|Kladivový zdvih|dumbbell|1||Jednoručky drž pri tele, dlane k sebe.;Zdvihni ich k ramenám bez vytáčania.;Pomaly spúšťaj.|Zápästia drž rovno.
incline-db-curl|Incline Dumbbell Curl|Bicepsový zdvih na šikmej lavici|dumbbell|2||Opri sa o šikmú lavicu, ruky voľne visia.;Zdvihni jednoručky k ramenám.;Pomaly spúšťaj do natiahnutia.|Lakte neposúvaj dopredu.
concentration-curl|Concentration Curl|Koncentrovaný zdvih|dumbbell|1|u|Sadni si, lakeť opri o vnútro stehna.;Zdvihni jednoručku k ramenu.;Pomaly spúšťaj.|Hore na sekundu zatni biceps.`,
  triceps: `
tricep-pushdown|Tricep Pushdown|Stláčanie kladky na triceps|gym|1||Postav sa k hornej kladke, lakte pri tele.;Stlač rukoväť dole do vystretia.;Pomaly sa vráť.|Hýbe sa len predlaktie.
skull-crusher|Skull Crusher|Francúzsky tlak ležmo|gym|2||Ľahni si, činku drž nad hrudníkom.;Pokrč lakte a spúšťaj ju k čelu.;Vystri ruky.|Lakte smerujú hore, nerozťahuj ich.
cable-overhead-tricep-extension|Cable Overhead Tricep Extension|Triceps nad hlavou na kladke|gym|2||Postav sa chrbtom ku kladke, lano drž za hlavou.;Vystri ruky dopredu a hore.;Pomaly pokrč lakte.|Lakte drž pri hlave.
close-grip-bench-press|Close-Grip Bench Press|Bench press na úzko|gym|2||Ľahni si, činku chyť na šírku ramien.;Spúšťaj ju na spodok hrudníka, lakte pri tele.;Vytlač hore.|Príliš úzky úchop zaťažuje zápästia.
overhead-tricep-extension|Overhead Tricep Extension|Triceps s jednoručkou nad hlavou|dumbbell|1||Jednoručku drž oboma rukami nad hlavou.;Pokrč lakte a spusti ju za hlavu.;Vystri ruky.|Lakte smerujú dopredu, neprehýbaj sa.
tricep-kickback|Tricep Kickback|Zapažovanie na triceps v predklone|dumbbell|1||Predkloň sa, lakte drž pri tele v pravom uhle.;Vystri ruky dozadu.;Pomaly pokrč.|Ramená sa nehýbu.
bench-dips|Bench Dips|Triceps o lavicu|body|1||Ruky opri za sebou o lavicu, nohy pred seba.;Klesaj, kým sú lakte asi v pravom uhle.;Vytlač sa hore.|Chrbát drž tesne pri lavici; pri bolesti ramien vynechaj.
diamond-push-ups|Diamond Push-Ups|Diamantové kľuky|body|2||Ruky polož pod hrudník, palce a ukazováky sa dotýkajú.;Klesaj, lakte idú popri tele.;Vytlač sa hore.|Telo je rovné; ľahšie na kolenách.
close-grip-push-ups|Close-Grip Push-Ups|Úzke kľuky|body|1||Ruky polož na zem blízko seba pod hrudník.;Klesaj, lakte drž pri tele.;Vytlač sa hore.|Ľahší variant je na kolenách.`,
  calves: `
standing-calf-raise|Standing Calf Raise|Výpony v stoji na stroji|gym|1||Ramená opri pod opierky, špičky na hranu.;Zdvihni sa čo najvyššie na špičky.;Pomaly klesaj pod úroveň hrany.|Hore na sekundu vydrž.
seated-calf-raise|Seated Calf Raise|Výpony v sede na stroji|gym|1||Sadni si, opierku polož na stehná nad kolená.;Zdvihni päty čo najvyššie.;Pomaly klesaj do natiahnutia.|Neodrážaj sa v spodnej polohe.
dumbbell-calf-raise|Dumbbell Calf Raise|Výpony s jednoručkami|dumbbell|1||Postav sa s jednoručkami pri tele.;Zdvihni sa na špičky.;Pomaly klesaj.|Hore na sekundu vydrž.
bodyweight-calf-raise|Bodyweight Calf Raise|Výpony na špičky|body|1||Postav sa na šírku bokov.;Zdvihni sa čo najvyššie na špičky.;Pomaly klesaj.|Váhu drž nad palcami.
single-leg-calf-raise|Single-Leg Calf Raise|Výpony na jednej nohe|body|1|u|Pridrž sa opory a postav sa na jednu nohu.;Zdvihni sa na špičku.;Pomaly klesaj.|Koleno drž vystreté.`,
  core: `
cable-crunch|Cable Crunch|Skracovačky na kladke|gym|2||Kľakni si pod hornú kladku, lano drž pri hlave.;Zaguľať chrbát a stiahni lakte ku stehnám.;Pomaly sa vráť.|Neťahaj rukami, pracuje brucho.
hanging-knee-raise|Hanging Knee Raise|Zdvíhanie kolien vo vise|gym|2||Zaves sa na hrazdu.;Zdvihni kolená k hrudníku.;Pomaly spúšťaj.|Nehojdaj sa.
captains-chair-knee-raise|Captain's Chair Knee Raise|Zdvíhanie kolien v opore|gym|1||Predlaktia opri o opierky, chrbát o opierku.;Zdvihni kolená k hrudníku.;Pomaly spúšťaj.|Nešvihaj nohami.
cable-pallof-press|Cable Pallof Press|Pallofov tlak na kladke|gym|1|u|Postav sa bokom ku kladke, rukoväť drž pri hrudníku.;Vytlač ruky pred seba a na 2 sekundy vydrž.;Pomaly sa vráť.|Nedovoľ kladke, aby ti vytočila trup.
plank|Plank|Doska (plank)|body|1|s|Opri sa o predlaktia a špičky.;Spevni brucho a zadok, telo je rovné.;Vydrž a pokojne dýchaj.|Boky neprepadajú ani netrčia hore.
side-plank|Side Plank|Bočná doska|body|2|su|Ľahni si na bok a opri sa o ruku alebo predlaktie.;Zdvihni boky, telo je v jednej línii.;Vydrž a pokojne dýchaj.|Rameno je presne nad oporou.
dead-bug|Dead Bug|Dead bug (chrobák)|body|1|u|Ľahni si na chrbát, ruky hore, kolená v pravom uhle.;Spúšťaj opačnú ruku a nohu k zemi.;Vráť sa a vystriedaj strany.|Kríže tlač do zeme.
bird-dog|Bird Dog|Bird dog (na štyroch)|body|1|u|Kľakni si na štyri.;Vystri opačnú ruku a nohu do roviny.;Na 2 sekundy vydrž a vystriedaj.|Boky drž rovno.
bicycle-crunch|Bicycle Crunch|Bicykel|body|1|u|Ľahni si, ruky pri hlave, nohy zdvihni.;Pritiahni koleno k opačnému lakťu, druhú nohu vystri.;Plynule striedaj strany.|Hlavu neťahaj rukami.
crunches|Crunches|Skracovačky|body|1||Ľahni si, kolená pokrč, ruky pri hlave.;Zdvihni lopatky od zeme.;Pomaly sa vráť.|Kríže ostávajú na zemi.
russian-twist|Russian Twist|Ruské vytáčanie|body|1|u|Sadni si, kolená pokrč, trup mierne zakloň.;Vytoč trup na jednu stranu.;Potom na druhú.|Chrbát drž rovný.
lying-leg-raise|Lying Leg Raise|Zdvíhanie nôh ležmo|body|2||Ľahni si na chrbát, ruky pri tele.;Zdvihni vystreté nohy do kolmice.;Pomaly spúšťaj, nohy nepolož.|Keď sa kríže dvíhajú, pokrč kolená.
reverse-crunches|Reverse Crunches|Obrátené skracovačky|body|1||Ľahni si, kolená drž v pravom uhle.;Zdvihni boky a pritiahni kolená k hrudníku.;Pomaly spúšťaj.|Nešvihaj nohami.`,
};

/**
 * Cviky so skutočným videom z posilňovne (public/gym/video/<id>.mp4). Videá: Goulart, wger.de, licencia CC BY-SA 4.0,
 * skrátené na 10 s, zmenšené a bez zvuku. Pri každom je overené, že ukazuje práve tento cvik.
 */
export const VIDEO_CREDIT = { author: 'Goulart', source: 'https://wger.de', license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/' };
export const VIDEOS = new Set(
  `
  assisted-pull-ups barbell-curl barbell-row bench-press bent-over-db-row bicep-curl bulgarian-split-squat cable-curl
  cable-fly cable-overhead-tricep-extension chest-supported-machine-row db-bench-press db-fly db-lunge deadlift dips
  dumbbell-front-raise dumbbell-romanian-deadlift face-pull front-squat hack-squat hammer-curl hip-thrust
  incline-db-press lat-pulldown lateral-raise leg-curl leg-press machine-reverse-fly machine-shoulder-press ohp
  overhead-tricep-extension rear-delt-fly seated-cable-row seated-calf-raise seated-db-press seated-leg-curl
  single-arm-db-row skull-crusher smith-machine-squat squat standing-calf-raise straight-arm-pulldown tricep-kickback
  tricep-pushdown
`.trim().split(/\s+/)
);
/** Čím sa video líši od popisu. */
export const VIDEO_NOTE = { 'rear-delt-fly': 'Na videu je variant v sede.' };

export const EXERCISES = Object.entries(DATA).flatMap(([slot, text]) =>
  text
    .trim()
    .split('\n')
    .map((line) => {
      const [id, en, name, equip, level, flags, steps, tip] = line.split('|');
      return { id, en, name, slot, equip, level: Number(level), timed: flags.includes('s'), perSide: flags.includes('u'), steps: steps.split(';'), tip };
    })
);

export const EXERCISE = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));

/** Statická poloha (výdrž) má len jeden obrázok. */
export const imagesOf = (e) => (e.timed ? [0] : [0, 1]).map((n) => '/gym/img/' + e.id + '-' + n + '.webp');
