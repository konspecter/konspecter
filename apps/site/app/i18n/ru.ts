import type { Dictionary } from "./i18n";

/** Russian. Plural forms: one (1, 21), few (2–4), many (0, 5–20), other (fractions). */
export const ru: Dictionary = {
  "site.title": "Konspecter",
  "site.description":
    "Записная книжка для всего, что стоит сохранить: пишите, мгновенно находите, работайте без интернета на компьютере, телефоне и в браузере.",
  "site.skipToContent": "Перейти к содержимому",
  "site.home": "Главная Konspecter",
  "site.language": "Язык",
  "site.languageApply": "Сменить",
  "site.toLight": "Включить светлую тему",
  "site.toDark": "Включить тёмную тему",
  "site.sourceCode": "Konspecter на GitHub",
  "site.footerLinks": "О сайте",
  "site.download": "Скачать",
  "site.markdown": "Шпаргалка по Markdown",
  "site.tagChain": "Tag-Chain",
  "site.terms": "Условия и оферта",
  "site.privacy": "Конфиденциальность",
  "site.footer": "Konspecter — записная книжка для всего, что стоит сохранить.",

  "contacts.label": "Контакты",
  "contacts.telegram": "Telegram",
  "contacts.vk": "ВКонтакте",
  "contacts.github": "Оставить отзыв на GitHub",

  "home.title": "Познал. Сохранил. Вернулся.",
  "home.lead":
    "Лекции и книги, рецепты и поездки, работа и идеи: запишите их в Konspecter и найдите за секунду. Он работает без интернета — на компьютере, на телефоне и в браузере, — а ваши записи остаются вашими.",
  "home.specimenLabel": "Конспект в том виде, в каком его хранит Konspecter",
  "home.examples": "Примеры",
  "home.exampleOf": "{name}, {index} из {count}",
  "home.example.recipe": "Рецепт",
  "home.example.devops": "DevOps",
  "home.example.rust": "Rust",
  "home.example.books": "Книги",
  "home.download": "Скачать для {platform}",
  "home.openWeb": "Открыть в браузере",
  "home.featuresTitle": "Почему Konspecter",
  "home.feature.write.title": "Просто начните писать",
  "home.feature.write.text":
    "Простая страница с заголовками, списками и чек-листами. Ничему не нужно учиться: просто пишите.",
  "home.feature.find.title": "Найдётся всё и сразу",
  "home.feature.find.text":
    "Начните вводить слово, которое помните, и конспект появится, пока вы печатаете, — среди всего, что вы когда-либо записали.",
  "home.feature.tags.title": "Теги вместо папок",
  "home.feature.tags.text":
    "Напишите #рецепты или #работа#встречи в любом месте текста, и конспект сам пропишется в нужной теме. Один конспект может быть сразу в нескольких. {tagChain}",
  "home.feature.tags.link": "Как теги строят дерево",
  "home.feature.offline.title": "Нет интернета? Не беда",
  "home.feature.offline.text":
    "Всё хранится на вашем устройстве, поэтому Konspecter открывается сразу и работает в самолёте и в метро. А когда сеть вернётся, всё будет согласовано.",
  "home.feature.devices.title": "На всех ваших устройствах",
  "home.feature.devices.text":
    "Подключите компьютер, телефон и браузер к одному аккаунту — достаточно отсканировать QR-код, — и конспект, написанный на одном, появится на остальных. Или синхронизируйте их по-своему: через облачный диск или собственный сервер.",
  "home.feature.devices.textNone":
    "Компьютер, телефон и браузер могут работать с одними и теми же конспектами: синхронизируйте их по-своему — через облачный диск, импорт и экспорт или собственный сервер.",
  "home.feature.private.title": "Личное и только ваше",
  "home.feature.private.text":
    "Прежде чем покинуть устройство, конспекты шифруются паролем, который знаете только вы: прочитать их не может никто, даже сервер, на котором они хранятся, — кроме тех, которыми вы сами решите поделиться. А каждый конспект — обычный текстовый файл, который откроется где угодно.",
  "home.feature.private.textNone":
    "Konspecter никуда не отправляет ваши конспекты: это обычные текстовые файлы, которые попадают только туда, куда вы их положите, и открываются где угодно.",
  "home.markdown.title": "Konspecter говорит на Markdown",
  "home.markdown.text":
    "Каждый конспект — обычный Markdown: несколько простых знаков, вроде # для заголовка или ** для жирного. Писать можно и без них, оформление возьмёт на себя панель инструментов. А чтобы пользоваться Konspecter на все 100 %, потратьте десять минут на Markdown: он так же работает во многих других редакторах.",
  "home.markdown.marks": "Знаки Markdown",
  "home.markdown.cheatsheet": "Шпаргалка по Markdown",
  "home.markdown.guide": "Почитать о Markdown",
  "home.free": "Бесплатно и без регистрации.",
  "home.allPlatforms": "Все платформы",
  "home.sync.title": "Синхронизация между устройствами",
  "home.sync.lead":
    "Konspecter не нужен сервер: каждое устройство хранит конспекты у себя. Чтобы они везде были одинаковыми, синхронизируйте их по-своему или через синхронизацию Konspecter.",
  "home.sync.leadNone":
    "Konspecter не нужен сервер: каждое устройство хранит конспекты у себя. Чтобы они везде были одинаковыми, синхронизируйте их по-своему.",
  "home.sync.free": "Бесплатно",
  "home.sync.own.title": "По-своему",
  "home.sync.own.headline": "Без аккаунта",
  "home.sync.own.folder":
    "На компьютере каждый конспект — файл Markdown в папке. Держите эту папку на Яндекс Диске, в iCloud Drive, Dropbox, Syncthing или Git («Настройки → Библиотека → Добавить папку…»), и все ваши компьютеры будут работать с ней.",
  "home.sync.own.transfer":
    "На телефоне и в браузере переносите конспекты файлами .md, папкой или архивом ZIP в разделе «Настройки → Импорт и экспорт».",
  "home.sync.own.server":
    "А можно запустить собственный сервер Konspecter: это бесплатно, и он запускается из готовых образов.",
  "home.sync.own.guide": "Как запустить свой сервер",
  "home.sync.service.title": "Синхронизация Konspecter",
  "home.sync.service.text":
    "Подключите компьютер, телефон и браузер к одному аккаунту — достаточно отсканировать QR-код, — и конспект, написанный на одном, появится на остальных. Прежде чем данные будут синхронизированы, они шифруются паролем, который знаете только вы: прочитать их не может даже сервер, который их хранит, — кроме тех, которыми вы сами решите поделиться.",
  "home.sync.every": "раз в {period}",
  "home.sync.for": "за {period}",
  "home.sync.cancel": "Отменить можно в любой момент.",
  "home.sync.trial": "Первые {trial} бесплатно.",
  "home.sync.connect": "Подключить устройства",
  "home.sync.try": "Попробовать бесплатно",
  "home.sync.buy": "Подписаться",
  "home.sync.terms": "Цены и условия",
  "home.downloadsTitle": "Установить Konspecter",
  "home.downloadsLead": "Одно и то же приложение на компьютере, на телефоне и в браузере.",
  "home.downloadsMore": "Помощь с установкой, все релизы и не только",
  "home.platform.macos": "macOS",
  "home.platform.windows": "Windows",
  "home.platform.linux": "Linux",
  "home.platform.android": "Android",
  "home.platform.web": "Веб",
  "home.platformNote.macos": "Apple silicon и Intel",
  "home.platformNote.windows": "Windows 10 и новее",
  "home.platformNote.linux": "AppImage и .deb",
  "home.platformNote.android": "Android 7 и новее",
  "home.platformNote.web": "Любой современный браузер, можно установить как приложение",
  "home.macosFirstOpen":
    "Приложение для macOS пока не заверено Apple. В первый раз откройте его, затем нажмите «Всё равно открыть» в Системных настройках → Конфиденциальность и безопасность.",
  "home.get": "Скачать",
  "home.open": "Открыть",
  "home.rustore": "Доступно в RuStore",
  "home.rustoreLead": "Доступно в",

  "download.title": "Скачать Konspecter",
  "download.lead":
    "Одно и то же приложение на компьютере, на телефоне и в браузере. Бесплатно и без регистрации.",
  "download.none": "Приложения лежат на {releases}.",
  "download.releasesPage": "странице релизов на GitHub",
  "download.macos.title": "Первый запуск на Mac",
  "download.macos.why":
    "Приложение пока не заверено Apple, поэтому при первом запуске macOS переспрашивает:",
  "download.macos.step1":
    "Перетащите Konspecter в «Программы» и откройте его. macOS скажет, что не может проверить приложение: нажмите «Готово».",
  "download.macos.step2":
    "Откройте «Системные настройки → Конфиденциальность и безопасность», найдите сообщение о Konspecter, нажмите «Всё равно открыть» и подтвердите.",
  "download.macos.terminal": "Или один раз выполните в Терминале:",
  "download.macos.keychain":
    "Если macOS попросит пароль для входа, чтобы использовать «Konspecter WebCrypto Master Key», введите его и нажмите «Разрешать всегда». Достаточно одного раза, и после обновлений тоже.",
  "download.android.title": "Установка на Android",
  "download.android.text":
    "Приложение скачивается файлом APK. Откройте его после загрузки; если Android спросит, разрешите браузеру устанавливать приложения и нажмите «Установить».",
  "download.android.rustore": "Или установите его из {rustore} — так оно будет обновляться само.",
  "download.web.title": "В браузере",
  "download.web.text":
    "Веб-приложение работает в любом современном браузере, а после первого открытия — и без интернета. Чтобы оно стало отдельным приложением, нажмите «Установить» в адресной строке Chrome или Edge, а в Safari — «Добавить в Dock» или «На экран „Домой“».",
  "download.library.title": "Где хранятся конспекты",
  "download.library.text":
    "На компьютере каждый конспект — файл Markdown в папке Konspecter в вашей домашней папке; другие можно добавить в «Настройки → Библиотека → Добавить папку…», и приложение работает со всеми сразу. На телефоне и в браузере они хранятся внутри приложения, а «Настройки → Импорт и экспорт» переносит их туда и обратно.",
  "download.more.title": "Ещё",
  "download.more.releases": "Все релизы и что в них изменилось",
  "download.more.source": "Исходный код на GitHub",
  "download.more.cheatsheet": "Шпаргалка по Markdown",
  "download.more.guide": "Почитать о Markdown",
  "download.more.selfHosting": "Свой сервер синхронизации",

  "cheatsheet.title": "Шпаргалка по Markdown",
  "cheatsheet.lead":
    "Знаки, которые нужны чаще всего. Набирайте их в редакторе Markdown или оформляйте текст панелью инструментов в текстовом редакторе: Konspecter в любом случае сохранит тот же Markdown.",
  "cheatsheet.what": "Что",
  "cheatsheet.type": "Пишете",
  "cheatsheet.get": "Получаете",
  "cheatsheet.section.text": "Текст",
  "cheatsheet.section.lists": "Списки",
  "cheatsheet.section.blocks": "Блоки",
  "cheatsheet.section.tags": "Теги",
  "cheatsheet.tagsLead":
    "Собственный знак Konspecter: # прямо перед словом, в любом месте текста. Конспект сам появится под этим тегом. {link}",
  "cheatsheet.tagChain": "Как теги строят дерево",
  "cheatsheet.clue.heading": "Заголовки",
  "cheatsheet.clue.paragraph": "Абзацы: между ними пустая строка",
  "cheatsheet.clue.bold": "Жирный",
  "cheatsheet.clue.italic": "Курсив",
  "cheatsheet.clue.strike": "Зачёркнутый",
  "cheatsheet.clue.code": "Код в строке",
  "cheatsheet.clue.link": "Ссылка",
  "cheatsheet.clue.bullets": "Маркированный список",
  "cheatsheet.clue.numbered": "Нумерованный список",
  "cheatsheet.clue.tasks": "Чек-лист",
  "cheatsheet.clue.quote": "Цитата",
  "cheatsheet.clue.codeBlock": "Блок кода",
  "cheatsheet.clue.rule": "Разделитель",
  "cheatsheet.clue.table": "Таблица",
  "cheatsheet.clue.tag": "Тег",
  "cheatsheet.clue.chain": "Тег внутри тега",
  "cheatsheet.clue.tags": "Несколько тегов",
  "cheatsheet.more": "Это краткая версия. {link} — подробно о каждом знаке.",
  "cheatsheet.guide": "Статья на Доке",

  "tagChain.title": "Tag-Chain: теги, из которых растёт дерево",
  "tagChain.lead":
    "В Konspecter не нужно заводить папки и раскладывать по ним конспекты. Вы пишете тег-другой прямо в тексте, а Konspecter сам строит из них дерево. Вот как это устроено.",
  "tagChain.write": "Пишете",
  "tagChain.get": "Получаете",
  "tagChain.tree": "Дерево",
  "tagChain.conspects": "Три конспекта",
  "tagChain.tag.title": "Тег — это слово с # впереди",
  "tagChain.tag.text":
    "Поставьте # прямо перед словом в любом месте конспекта: в предложении, заголовке или списке. Конспект появится под этим тегом. Заглавные буквы не важны: #Рецепты и #рецепты — один тег.",
  "tagChain.chain.title": "Каждый # — ещё один уровень",
  "tagChain.chain.text":
    "Напишите теги подряд, без пробелов, и каждый окажется внутри предыдущего: три тега подряд — три уровня дерева. Если между ними пробел, это отдельные теги.",
  "tagChain.shared.title": "Один тег — в разных местах",
  "tagChain.shared.text":
    "Тег — это одно слово, поэтому одно и то же слово может стоять под разными темами. Италия может быть и в путешествиях, и в рецептах, и всё равно это один тег. Конспект только с тегом #италия появится везде, где есть Италия.",
  "tagChain.find.title": "Как найти конспекты",
  "tagChain.find.text":
    "Найдите #италия — и увидите все конспекты с этим тегом, где бы он ни стоял в дереве. Добавьте слово, например паста #италия, чтобы сузить поиск. Или щёлкните папку в дереве, чтобы увидеть конспекты в ней.",
  "tagChain.folders.title": "Папки на компьютере",
  "tagChain.folders.text":
    "На компьютере каждый конспект — это файл, а дерево — это ещё и папки, в которых лежат файлы. Папку выбирает первая цепочка тегов: измените её, и файл переедет. Положите файл в папку сами — и Konspecter допишет в него теги этой папки.",
  "tagChain.why.title": "Почему так",
  "tagChain.why.short":
    "Короткие имена, которые можно использовать снова: одна Италия, а не отдельная под каждой темой.",
  "tagChain.why.inPlace":
    "Не нужен отдельный список категорий, который надо держать в порядке: дерево — это то, что написано в конспектах.",
  "tagChain.why.plain":
    "Теги — обычный текст, поэтому они понятны в любом другом редакторе и остаются с конспектами, куда бы те ни попали.",
  "tagChain.spec.title": "Полная спецификация",
  "tagChain.spec.text":
    "Tag-Chain — открытая спецификация. Все правила с примерами — на GitHub, на английском:",
  "tagChain.spec.spec": "Спецификация Tag-Chain",
  "tagChain.spec.rules": "Как Konspecter читает теги",
  "tagChain.spec.folders": "Как папки на компьютере следуют за тегами",
  "tagChain.spec.credit":
    "Встраиваете Tag-Chain в своё приложение? Пожалуйста, укажите спецификацию как источник.",

  "site.signIn": "Войти",
  "site.signOut": "Выйти",
  "site.account": "Аккаунт",
  "site.settings": "Настройки аккаунта",

  "settings.title": "Настройки",
  "settings.lead": "Вы вошли как {email}.",
  "settings.leadNamed": "Здравствуйте, {name}. Вы вошли как {email}.",
  "settings.accountId": "ID вашего аккаунта — для тех, кто хочет поделиться с вами конспектами:",
  "settings.sections": "Разделы настроек",
  "settings.status.trialing": "Пробный период до {date}",
  "settings.status.granted": "Бесплатно до {date}",
  "settings.status.lifetime": "Навсегда",
  "settings.status.active": "Активна",
  "settings.status.past_due": "Платёж не прошёл",
  "settings.status.canceled": "До {date}",
  "settings.status.expired": "Не активна",
  "settings.secrets.title": "Секреты",
  "settings.secrets.lead":
    "В приложении PIN-код скрывает секретные конспекты с экрана, пока его не введут, и на всех синхронизированных устройствах он один. Забыли его? Сбросьте здесь: он пропадёт на всех устройствах, а новый можно задать на любом в «Настройки → Секреты». Секретные теги останутся.",
  "settings.secrets.reset": "Сбросить PIN-код секретов",
  "settings.secrets.done":
    "PIN-код сброшен. Каждое устройство забудет его при следующей синхронизации.",
  "settings.secrets.wasReset":
    "PIN-код сброшен {date}. Задайте новый в приложении, в «Настройки → Секреты», на любом устройстве.",
  "settings.secrets.none": "Ни одно устройство ещё не синхронизировало PIN-код.",
  "settings.secrets.failed":
    "Не удалось загрузить настройки секретов. Обновите страницу, чтобы попробовать снова.",
  "settings.name.title": "Ваше имя",
  "settings.name.label": "Имя",
  "settings.name.hint":
    "Этим именем я приветствую вас на этой странице. Оставьте пустым — будет видна почта.",
  "settings.name.save": "Сохранить имя",
  "settings.name.saved": "Имя сохранено.",
  "settings.connect.title": "Подключить приложение",
  "settings.connect.lead":
    "Покажите QR-код и отсканируйте его в Konspecter на телефоне (Настройки → Синхронизация → Сканировать QR-код). Приложение подключится к этому аккаунту — без ввода кода.",
  "settings.connect.inactive":
    "Синхронизация для этого аккаунта не активна, поэтому новое приложение не подключить. Уже подключённые можно отключить ниже.",
  "settings.connect.show": "Показать QR-код",
  "settings.connect.again": "Показать новый код",
  "settings.connect.done": "Готово",
  "settings.connect.qrLabel": "QR-код для подключения приложения к этому аккаунту",
  "settings.connect.scan":
    "Сканируйте его только своими устройствами: кто его отсканирует, тот подключит приложение к вашему аккаунту. Чтобы открыть конспекты, приложению всё равно понадобится ваш пароль шифрования.",
  "settings.connect.scanWithKey":
    "Сканируйте его только своими устройствами: в нём и ваш ключ шифрования, так что кто его отсканирует, тот подключит приложение, которое откроет ваши конспекты.",
  "settings.connect.withKey":
    "Этот браузер помнит ваш ключ шифрования, поэтому приложение откроет конспекты без пароля.",
  "settings.connect.withoutKey": "Затем приложение попросит пароль шифрования.",
  "settings.connect.rememberLink": "Подключать без него",
  "settings.connect.expires": "Код сработает один раз и действует {minutes} мин.",
  "settings.connect.link": "Нет камеры? Вставьте в приложение эту ссылку",
  "settings.connect.connected":
    "{name} подключено. Откройте синхронизацию в приложении паролем шифрования.",
  "settings.connect.connectedWithKey": "{name} подключено и синхронизируется.",
  "settings.connect.expired":
    "Срок действия кода истёк. Покажите новый, чтобы подключить приложение.",
  "settings.devices.title": "Подключённые устройства",
  "settings.devices.lead":
    "Приложения, которые синхронизируются с этим аккаунтом. Отключённое устройство перестаёт синхронизироваться и сохраняет свои конспекты. Отключённое с очисткой — удаляет их.",
  "settings.devices.empty":
    "Устройств пока нет. Подключите приложение по QR-коду выше или откройте в нём «Настройки», затем «Синхронизация», и выберите «Войти через браузер».",
  "settings.devices.failed":
    "Не удалось загрузить устройства. Обновите страницу, чтобы попробовать снова.",
  "settings.devices.platformVersion": "{platform}, версия {version}",
  "settings.devices.lastSynced": "Синхронизировано {when}",
  "settings.devices.lastActive": "Было активно {when}",
  "settings.devices.connected": "Подключено {when}",
  "settings.devices.disconnect": "Отключить",
  "settings.devices.disconnectNamed": "Отключить {name}",
  "settings.devices.disconnected":
    "{name} отключено. Конспекты остаются на устройстве, синхронизация остановлена.",
  "settings.devices.wipe": "Отключить и очистить…",
  "settings.devices.wipeNamed": "Отключить и очистить {name}",
  "settings.devices.wipeTitle": "Отключить и очистить {name}?",
  "settings.devices.wipeText":
    "{name} сразу перестанет синхронизироваться. Когда устройство в следующий раз выйдет в сеть, оно удалит свои конспекты и выйдет из синхронизации. На компьютере Markdown-файлы, которые охватывает синхронизация, удаляются насовсем, а не в корзину; другие файлы в папке остаются. Несинхронизированные изменения пропадут. В аккаунте и на других устройствах все конспекты сохранятся.",
  "settings.devices.wipeCancel": "Отмена",
  "settings.devices.wipeConfirm": "Отключить и очистить",
  "settings.devices.wiped":
    "{name} отключено. Оно удалит свои конспекты, когда в следующий раз выйдет в сеть.",
  "settings.devices.waitingToWipe":
    "Отключено {when}. Удалит свои конспекты, когда в следующий раз выйдет в сеть.",
  "settings.devices.forget": "Убрать из списка",
  "settings.devices.forgetNamed": "Убрать {name} из списка",
  "settings.devices.forgotten":
    "{name} убрано из списка. Если оно снова выйдет в сеть, то не будет очищено, а только перестанет синхронизироваться.",
  "settings.delete.title": "Удаление аккаунта",
  "settings.delete.lead":
    "Аккаунт удаляется вместе со всеми конспектами, которые он хранит на сервере, а все устройства отключаются. Конспекты на ваших устройствах остаются. Отменить это нельзя.",
  "settings.delete.label": "Введите {email} для подтверждения",
  "settings.delete.submit": "Удалить аккаунт",
  "settings.delete.signInAgain":
    "Чтобы удалить аккаунт, сначала войдите заново. Так я буду уверен, что это вы, а не браузер, в котором кто-то забыл выйти.",
  "settings.delete.signInAgainButton": "Войти заново",

  "encryption.title": "Шифрование",
  "encryption.lead":
    "Конспекты шифруются на ваших устройствах до синхронизации ключом, который открывает только ваш пароль шифрования. Сервер хранит шифротекст и прочитать его не может. Исключение — то, чем вы делитесь: читаемая копия хранится на сервере, пока вы не закроете доступ.",
  "encryption.loading": "Проверяю шифрование…",
  "encryption.needsScript": "Настройки шифрования работают в браузере, для них нужен JavaScript.",
  "encryption.offLead":
    "Шифрование ещё не настроено, поэтому ничего не синхронизируется. Выберите пароль шифрования: его нужно будет один раз ввести на каждом устройстве. Это не пароль от аккаунта, и сбросить его за вас я не смогу.",
  "encryption.newPassphrase": "Новый пароль шифрования",
  "encryption.repeatPassphrase": "Повторите пароль",
  "encryption.passphraseHint":
    "Не короче {count} символов. Хорошо подходят несколько несвязанных слов.",
  "encryption.setUp": "Настроить шифрование",
  "encryption.recoveryLead":
    "Это ваш ключ восстановления. Если вы забудете пароль, только с ним можно задать новый. Запишите его или сохраните в менеджере паролей: он показывается только сейчас.",
  "encryption.recoveryKey": "Ключ восстановления",
  "encryption.copy": "Скопировать",
  "encryption.copied": "Скопировано",
  "encryption.finishSetUp": "Завершить настройку",
  "encryption.setUpDone":
    "Шифрование настроено. Приложениям, подключённым QR-кодом из этого браузера, пароль не нужен; остальные спросят его один раз.",
  "encryption.onLead": "Шифрование включено с {date}.",
  "encryption.remembered":
    "Этот браузер помнит ключ: приложения, подключённые его QR-кодами, открывают конспекты без пароля.",
  "encryption.forget": "Забыть в этом браузере",
  "encryption.forgotten":
    "Этот браузер больше не помнит ключ. Приложения, которые вы подключите, спросят пароль.",
  "encryption.remember": "Подключать приложения без пароля",
  "encryption.rememberLead":
    "Введите пароль один раз, и этот браузер запомнит ключ. Его QR-коды будут передавать ключ приложению, и пароль приложению не понадобится. Делайте это только на своём компьютере; при выходе из аккаунта ключ забывается.",
  "encryption.passphrase": "Пароль шифрования",
  "encryption.rememberSubmit": "Запомнить в этом браузере",
  "encryption.rememberedNow":
    "Теперь этот браузер помнит ключ. Приложениям, подключённым его QR-кодами, пароль не нужен.",
  "encryption.change": "Сменить пароль шифрования",
  "encryption.currentPassphrase": "Текущий пароль",
  "encryption.changeSubmit": "Сменить пароль",
  "encryption.changed":
    "Пароль сменён. Уже разблокированные устройства продолжают синхронизацию; новым нужен новый пароль.",
  "encryption.recover": "Забыли пароль?",
  "encryption.recoverLead": "Задайте новый пароль с помощью ключа восстановления.",
  "encryption.recoverSubmit": "Задать новый пароль",
  "encryption.reset": "Сбросить шифрование",
  "encryption.resetLead":
    "Если потеряны и пароль, и ключ восстановления: ключ и все конспекты на сервере удаляются. Устройства сохраняют свои конспекты и загрузят их снова, когда вы настроите шифрование заново и разблокируете их.",
  "encryption.resetConfirm": "Я понимаю, что конспекты на сервере будут удалены.",
  "encryption.resetSubmit": "Удалить копии на сервере и сбросить",
  "encryption.resetDone":
    "Шифрование сброшено, конспекты на сервере удалены. Настройте его снова, чтобы синхронизироваться.",
  "encryption.error.short": "Возьмите пароль подлиннее.",
  "encryption.error.mismatch": "Пароли не совпадают.",
  "encryption.error.wrongCurrent": "Текущий пароль неверный.",
  "encryption.error.wrongPassphrase": "Этот пароль не открывает ключ аккаунта.",
  "encryption.error.wrongRecovery": "Этот ключ восстановления не открывает ключ аккаунта.",
  "encryption.error.conflict":
    "Шифрование изменили в другом окне или на другом устройстве. Обновите страницу и попробуйте снова.",
  "encryption.error.gone": "Шифрование тем временем сбросили. Обновите страницу.",
  "encryption.error.signedOut": "Вы вышли из аккаунта. Войдите снова и повторите.",
  "encryption.error.network": "Сервер недоступен. Проверьте подключение и повторите.",
  "encryption.error.failed": "На сервере что-то пошло не так. Попробуйте ещё раз чуть позже.",

  "device.platform.web": "Браузер",
  "device.platform.macos": "macOS",
  "device.platform.windows": "Windows",
  "device.platform.linux": "Linux",
  "device.platform.android": "Android",
  "device.platform.ios": "iOS",
  "device.platform.other": "Другое",

  "activate.title": "Подключение устройства",
  "activate.lead":
    "Приложение просит доступ к синхронизации с {email}. Проверьте, что код совпадает с кодом в приложении.",
  "activate.codeLabelled": "Код {code}",
  "activate.warning":
    "Подтверждайте, только если вы сами начали подключение на своём устройстве. Подключённое приложение может читать и менять все синхронизируемые конспекты.",
  "activate.inactive":
    "Синхронизация для этого аккаунта не активна, поэтому это приложение пока не подключить.",
  "activate.toSubscription": "Включить синхронизацию в настройках",
  "activate.approve": "Подтвердить",
  "activate.deny": "Отклонить",
  "activate.enterLead": "Введите код, который показывает приложение.",
  "activate.codeLabel": "Код из приложения",
  "activate.continue": "Продолжить",
  "activate.approvedTitle": "Устройство подключено",
  "activate.approved":
    "{name} теперь синхронизируется с вашим аккаунтом. Вернитесь в приложение: дальше оно справится само.",
  "activate.toSettings": "Посмотреть подключённые устройства",
  "activate.deniedTitle": "Запрос отклонён",
  "activate.denied":
    "Ничего не подключено. Если подключение начинали не вы, просто ничего не делайте: код скоро истечёт.",

  "connect.title": "Откройте это в приложении",
  "connect.lead":
    "Этот QR-код подключает приложение Konspecter к аккаунту. Откройте Konspecter на этом устройстве, перейдите в Настройки → Синхронизация, выберите «Сканировать QR-код» и отсканируйте код ещё раз.",
  "connect.noApp": "Konspecter ещё не установлен?",
  "connect.get": "Установить приложение",

  "auth.email": "Почта",
  "auth.password": "Пароль",
  "auth.newPassword": "Новый пароль",
  "auth.showPassword": "Показать пароль",
  "auth.passwordHint": "Не меньше 8 символов.",
  "auth.working": "Минутку…",

  "providers.label": "Вход через другие сервисы",
  "providers.or": "или по почте",
  "providers.orShort": "или",
  "provider.google": "Войти через Google",
  "provider.github": "Войти через GitHub",
  "provider.linkedin": "Войти через LinkedIn",
  "provider.x": "Войти через X",
  "provider.yandex": "Войти с Яндекс ID",
  "provider.vk": "Войти с VK ID",
  "providerName.google": "Google",
  "providerName.github": "GitHub",
  "providerName.linkedin": "LinkedIn",
  "providerName.x": "X",
  "providerName.yandex": "Яндекс ID",
  "providerName.vk": "VK ID",

  "login.title": "Вход",
  "login.lead":
    "Я пришлю на почту одноразовый код для входа. Если аккаунта ещё нет, то создам его.",
  "login.submit": "Войти",
  "login.sendCode": "Прислать код",
  "login.usePassword": "С паролем",
  "login.withoutPassword": "Без пароля",
  "login.forgot": "Забыли пароль?",
  "login.noAccount": "Ещё нет аккаунта?",
  "login.register": "Создать",

  "register.title": "Создание аккаунта",
  "register.lead": "Я пришлю на почту код, чтобы подтвердить адрес.",
  "register.submit": "Создать аккаунт",
  "register.haveAccount": "Уже есть аккаунт?",
  "register.signIn": "Войти",
  "register.noPassword": "Не хотите хранить пароль? {link}: он тоже создаст аккаунт.",
  "register.codeLink": "Войдите по коду из письма",

  "code.title": "Проверьте почту",
  "code.lead": "Я отправил 6-значный код на {email}. Введите его здесь; код действует недолго.",
  "code.leadRegister":
    "Я отправил 6-значный код на {email}. Введите его здесь, чтобы создать аккаунт; код действует недолго.",
  "code.leadComplete":
    "Я отправил 6-значный код на {email}. Введите его, чтобы подтвердить адрес и завершить вход; код действует недолго.",
  "code.label": "Код",
  "code.submit": "Продолжить",
  "code.resend": "Прислать новый код",
  "code.resent": "Новый код уже в пути.",
  "code.otherEmail": "Указать другую почту",
  "code.startOver": "Начать заново",
  "code.signedInTitle": "Вы вошли",
  "code.signedIn": "Секунду, перехожу дальше…",

  "complete.title": "Подтвердите почту",
  "complete.lead":
    "От {provider} не пришёл подтверждённый адрес почты. Укажите свой, и я пришлю код для проверки. Если у вас уже есть аккаунт с этим адресом, вход через {provider} добавится к нему.",
  "complete.submit": "Прислать код",
  "complete.cancel": "Войти другим способом",

  "forgot.title": "Забыли пароль?",
  "forgot.lead": "Укажите почту, и я пришлю ссылку, чтобы задать новый пароль.",
  "forgot.submit": "Прислать ссылку",
  "forgot.sent":
    "Я отправил инструкции на {email}. Откройте ссылку из письма, чтобы задать новый пароль.",
  "forgot.back": "Вернуться ко входу",

  "reset.title": "Новый пароль",
  "reset.lead": "После этого вы выйдете из аккаунта на сайте на всех остальных устройствах.",
  "reset.submit": "Сохранить пароль",
  "reset.missing": "Ссылка неполная. Запросите новую.",
  "reset.requestNew": "Запросить новую ссылку",

  "authError.invalid_credentials": "Неверная почта или пароль.",
  "authError.invalid_email": "Введите правильный адрес почты.",
  "authError.weak_password": "Пароль должен быть не короче 8 символов.",
  "authError.password_required": "Введите пароль или попросите код.",
  "authError.invalid_code":
    "Код неверный или устарел. Проверьте последнее письмо или попросите новый код.",
  "authError.registration_closed": "Этот сервер не принимает новые аккаунты.",
  "authError.invalid_token": "Ссылка неверная, уже использована или устарела. Запросите новую.",
  "authError.rate_limited": "Слишком много попыток. Попробуйте снова через {minutes} мин.",
  "authError.mail": "Не удалось отправить письмо. Попробуйте позже.",
  "authError.not_configured": "Вход на этом сервере не настроен.",
  "authError.oauth_failed":
    "Не удалось войти через этот сервис. Попробуйте ещё раз или войдите по почте.",
  "authError.oauth_cancelled": "Вход отменён. Попробуйте ещё раз или войдите по почте.",
  "authError.provider_unavailable": "Этот способ входа на сервере не настроен.",
  "authError.identity_expired": "Вход занял слишком много времени. Начните заново.",
  "authError.invalid_name": "Имя — не длиннее 100 символов и без переносов строк.",
  "authError.email_mismatch": "Это не почта этого аккаунта. Введите её точно, чтобы подтвердить.",
  "authError.reauthentication_required": "Перед удалением аккаунта войдите заново.",
  "authError.invalid_user_code":
    "Ни одно устройство не ждёт этот код. Проверьте его или начните заново в приложении.",
  "authError.consent_required":
    "Чтобы оформить подписку, примите условия и автоматическое продление.",
  "authError.already_subscribed": "У аккаунта уже есть подписка. Обновите страницу.",
  "authError.gateway_failed": "Платёжный сервис не ответил. Попробуйте чуть позже.",
  "authError.unknown_price": "Этой цены больше нет. Обновите страницу и выберите снова.",
  "authError.unknown_gateway": "Этот способ оплаты на сервере не настроен.",
  "authError.not_subscribed":
    "Нет продлеваемой подписки, которую можно отменить. Обновите страницу.",
  "authError.not_resumable": "Эту подписку нельзя возобновить. Оформите новую.",
  "authError.billing_off": "Синхронизация на этом сервере бесплатна.",
  "authError.subscription_required":
    "Синхронизация для этого аккаунта не активна, поэтому новое приложение не подключить. Сначала включите её в настройках.",
  "authError.sync_unavailable": "Этот сервер не предлагает синхронизацию на вашем языке.",
  "authError.billing_unavailable": "Сейчас синхронизацию не запустить. Попробуйте через минуту.",
  "authError.unknown": "На сервере что-то пошло не так. Попробуйте чуть позже.",

  "error.title": "Страница не найдена",
  "error.notFound": "По этому адресу страницы нет.",
  "error.failed": "Не удалось показать страницу. Попробуйте ещё раз чуть позже.",
  "error.home": "На главную",

  "subscription.title": "Подписка",
  "subscription.state.trialing":
    "Во время пробного периода, до {date}, синхронизация бесплатна. Оформите подписку, чтобы она работала и дальше.",
  "subscription.state.granted":
    "Синхронизация бесплатна для вас до {date}. Оформите подписку, чтобы она работала и дальше.",
  "subscription.state.lifetime": "Синхронизация ваша навсегда: платить ничего не нужно.",
  "subscription.state.active":
    "Подписка оформлена: {price} раз в {period} через {gateway}. Следующий платёж — {date}.",
  "subscription.state.paidUntil": "Синхронизация оплачена до {date}.",
  "subscription.state.canceled":
    "Подписка отменена и не продлится. Синхронизация работает до {date}.",
  "subscription.state.paidOnce":
    "Синхронизация оплачена на {period}, до {date}. Сама она не продлевается: следующий период можно купить, когда захотите.",
  "subscription.state.past_due":
    "Последний платёж не прошёл; мы попробуем ещё раз. Синхронизация работает до {date}.",
  "subscription.state.paused":
    "Синхронизация приостановлена. Конспекты в сохранности — на ваших устройствах и на сервере; оформите подписку, и синхронизация продолжится с того же места.",
  "subscription.state.unpaid": "Синхронизация на этом сервере работает по подписке.",
  "subscription.unavailable": "Этот сервер не предлагает синхронизацию на русском языке.",
  "subscription.state.unpaidTrial":
    "Синхронизация на этом сервере работает по подписке. Первые {trial} бесплатно: начните пробный период здесь или подключите приложение.",
  "subscription.try": "Попробовать бесплатно",
  "subscription.pending":
    "Оплата была начата, но не завершена. Выберите период снова, чтобы начать заново.",
  "subscription.resumeLead":
    "Возобновите подписку, и она снова будет продлеваться автоматически с той же карты.",
  "subscription.resume": "Возобновить подписку",
  "subscription.choose": "Выберите период",
  "subscription.option": "{price} в {period}",
  "subscription.optionOnce": "{price} за {period}",
  "subscription.autoRenew": "Автопродление",
  "subscription.via": " через {gateway}",
  "subscription.consent":
    "Я принимаю {terms} и {privacy}. Подписка продлевается автоматически каждый период, пока я её не отменю.",
  "subscription.consentOnce": "Я принимаю {terms} и {privacy}.",
  "subscription.consentTerms": "условия оферты",
  "subscription.consentPrivacy": "политику конфиденциальности",
  "subscription.payHint":
    "Оплата проходит на странице {gateway}; данные карты на этот сайт не попадают.",
  "subscription.payHintSeveral":
    "Оплата проходит на странице платёжного сервиса; данные карты на этот сайт не попадают.",
  "subscription.steps": "Синхронизация включается в два шага:",
  "subscription.stepPay": "Оплатите её здесь.",
  "subscription.stepSetUp":
    "Настройте её ниже: выберите пароль шифрования, затем подключите свои устройства.",
  "subscription.stepsWhy":
    "Конспекты защищены сквозным шифрованием: ключ есть только у ваших устройств, поэтому второй шаг за вами, и пока он не сделан, ничего не синхронизируется.",
  "subscription.buyMore": "Продлить",
  "subscription.setup.encryption":
    "Первый шаг сделан: синхронизация оплачена. Остался один: настроить её. Конспекты защищены сквозным шифрованием, поэтому выберите пароль шифрования, затем подключите свои устройства. До этого ничего не синхронизируется.",
  "subscription.setup.encryptionGo": "Настроить шифрование",
  "subscription.setup.connect":
    "Первый шаг сделан: синхронизация оплачена, шифрование включено. Остался один: подключите свои устройства, и они начнут синхронизироваться.",
  "subscription.setup.connectGo": "Подключить приложение",
  "subscription.subscribe": "Оформить подписку",
  "subscription.pay": "Оплатить",
  "subscription.continue": "Перейти к оплате",
  "subscription.cancel": "Отменить подписку",
  "subscription.cancelLead":
    "Больше ничего не спишется. Синхронизация работает до {date}, затем приостановится; конспекты останутся на ваших устройствах и на сервере.",
  "subscription.cancelLeadNoTime":
    "Больше ничего не спишется, синхронизация приостановится; конспекты останутся на ваших устройствах и на сервере.",
  "subscription.cancelConfirm": "Да, отменить",
  "subscription.done.cancel": "Подписка отменена. Подтверждение придёт на вашу почту.",
  "subscription.done.resume": "Подписка снова продлевается.",
  "subscription.payments": "Платежи",
  "subscription.payment.succeeded": "Оплачено",
  "subscription.payment.failed": "Отклонено",
  "subscription.payment.refunded": "Возвращено",
  "subscription.payment.partially_refunded": "Частично возвращено",
  "subscription.unit.day": "день",
  "subscription.unit.week": "неделю",
  "subscription.unit.month": "месяц",
  "subscription.unit.quarter": "квартал",
  "subscription.unit.year": "год",
  "subscription.units.day": {
    one: "{count} день",
    few: "{count} дня",
    many: "{count} дней",
    other: "{count} дня",
  },
  "subscription.units.week": {
    one: "{count} неделю",
    few: "{count} недели",
    many: "{count} недель",
    other: "{count} недели",
  },
  "subscription.units.month": {
    one: "{count} месяц",
    few: "{count} месяца",
    many: "{count} месяцев",
    other: "{count} месяца",
  },
  "subscription.units.quarter": {
    one: "{count} квартал",
    few: "{count} квартала",
    many: "{count} кварталов",
    other: "{count} квартала",
  },
  "subscription.units.year": {
    one: "{count} год",
    few: "{count} года",
    many: "{count} лет",
    other: "{count} года",
  },

  "checkout.paidTitle": "Спасибо",
  "checkout.paid": "Подписка оплачена. Синхронизация работает до {date} и продлевается сама.",
  "checkout.paidNoDate": "Подписка оплачена.",
  "checkout.paidOnce": "Синхронизация оплачена до {date}. Сама она не продлевается.",
  "checkout.waitingTitle": "Ждём оплату",
  "checkout.waiting":
    "Платёжный сервис ещё не подтвердил оплату. Страница проверяет сама каждые несколько секунд. Её можно закрыть: в настройках, в подписке, видно, чем закончилась оплата.",
  "checkout.close": "Закрыть",
  "checkout.failedTitle": "Не оплачено",
  "checkout.failed": "Оплата не прошла. Деньги не списаны.",
  "checkout.unknown": "Такого платежа нет. Проверьте подписку в настройках.",
  "checkout.toSettings": "К подписке",

  "legal.updated": "Редакция от {date}",

  "cookies.label": "Файлы cookie",
  "cookies.notice":
    "Сайт использует только необходимые файлы cookie: сохранить сессию, помнить язык и выбранную Вами тему.",
  "cookies.more": "О файлах cookie",
  "cookies.ok": "Понятно",
  "cookies.name": "Cookie",
  "cookies.purpose": "Зачем",
  "cookies.lifetime": "Сколько хранится",
  "cookies.purpose.session": "Чтобы вы оставались в аккаунте",
  "cookies.purpose.pending": "Помнит адрес, пока вы вводите код для входа",
  "cookies.purpose.oauth": "Защищает вход через другой сервис",
  "cookies.purpose.link": "Связывает другой сервис с аккаунтом, пока вы это подтверждаете",
  "cookies.purpose.lang": "Ваш язык",
  "cookies.purpose.theme": "Ваша тема",
  "cookies.purpose.notice": "Что вы видели уведомление о cookie",
  "cookies.lifetime.session": "Пока вы не выйдете, или 30 дней без входа",
  "cookies.lifetime.minutes": "Несколько минут",
  "cookies.lifetime.year": "Год",
};
