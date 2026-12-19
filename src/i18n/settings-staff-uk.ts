export const settingsCopy = {
  team: {
    title: "Команда",
    help: "Як працює доступ",
    helpText:
      "Вхід лише через Google, окремого пароля немає. Ім’я та фото беруться з Google-акаунта після першого входу. Склад команди змінює суперадмін; прибрана адреса втрачає доступ одразу. Менеджеру недоступні товари, залишки й промокоди. Постійні адреси задані в змінних середовища й з панелі не прибираються. Докладніше — у довідці.",
    invite: "Додати доступ",
    inviteEmail: "Google-адреса",
    inviteRole: "Роль",
    inviteSubmit: "Додати",
    inviteConfirmTitle: "Дати доступ до адмінпанелі?",
    inviteConfirmBody:
      "Людина зможе увійти через Google і працювати з розділами, доступними для обраної ролі.",
    members: "Хто має доступ",
    changeRole: "Роль",
    roleConfirmTitle: "Змінити роль?",
    roleConfirmBody:
      "Доступ залежить від нової ролі. Менеджер не має доступу до товарів, залишків і промокодів.",
    revoke: "Прибрати",
    revokeConfirmTitle: "Прибрати доступ?",
    revokeConfirmBody:
      "Людина більше не зможе увійти. Її дії в історії записів зберігаються.",
    permanent: "Постійний",
    self: "Це ви",
    pending: "Ще не входив",
    lastSignIn: "Останній вхід",
    never: "—",
    empty: "Поки лише постійні суперадміни.",
    errors: {
      invalid: "Перевірте адресу й роль.",
      duplicate: "Ця адреса вже має доступ.",
      permanent: "Цю адресу задано в змінних середовища.",
      self: "Власний доступ змінити не можна.",
      denied: "Склад команди змінює суперадмін.",
      missing: "Запис уже видалено. Оновіть сторінку.",
      unavailable: "Не вдалося виконати дію. Спробуйте ще раз.",
    },
  },
  services: {
    title: "Сервіси",
    help: "Про цей розділ",
    helpText:
      "Тут зібрані кабінети сервісів сайту, сторінки магазину та робочі матеріали команди. Кнопка «і» біля назви підкаже, для чого потрібен сервіс.",
    documentation: {
      title: "Документація і ключі",
      summary: "Google Диск технічного акаунта",
      help: "Документація по сервісах, налаштування та ключі API — в окремих папках. Доступ обмежений: файли відкриті лише для акаунтів проєкту.",
      links: [
        {
          label: "Відкрити Google Диск",
          href: "https://drive.google.com/drive/u/0/folders/1Vl6SkraSyahpERZW7XcB2vUewRi5R7rE",
        },
      ],
      warning:
        "Ключі API не дублюються в адмінці навмисно: панель відкривають кілька людей, а документацію — лише технічний акаунт.",
    },
    board: {
      title: "Дошка проєкту в Trello",
      summary: "Завдання, домовленості та ідеї команди",
      help: "Відкрийте картку завдання, щоб переглянути опис, коментарі та поточний етап роботи.",
      links: [
        {
          label: "Відкрити дошку Trello",
          href: "https://trello.com/b/9aGbf6Kz/ukrainian-caviar-berry",
        },
      ],
    },
    groups: [
      {
        title: "Сервіси Google",
        widgets: [
          {
            id: "search-console",
            title: "Google Search Console",
            summary: "Індексація сторінок і переходи з пошуку",
            help: "Перевірте, чи Google проіндексував конкретну сторінку caviar.net.ua і за якими запитами покупці знаходять сайт.",
            links: [
              {
                label: "Відкрити Search Console",
                href: "https://search.google.com/search-console?resource_id=sc-domain%3Acaviar.net.ua",
              },
            ],
          },
          {
            id: "analytics",
            title: "Google Analytics 4",
            summary: "Сеанси, джерела, товари й оформлення",
            help: "Відвідування потрапляють у GA4 після згоди. Для аналізу пошуку, товарних переходів і картки компанії підключено Search Console, Merchant Center і Профіль компанії. Повну суму оплат перевіряйте в магазині.",
            links: [
              {
                label: "Відкрити Google Analytics",
                href: "https://analytics.google.com/analytics/web/#/a419973734p569037201/reports/intelligenthome",
              },
            ],
          },
          {
            id: "merchant-center",
            title: "Google Merchant Center",
            summary: "Товари магазину в Google",
            help: "Українські фасування оновлюються з фіда сайту. Google також може знайти англомовні пропозиції самостійно. Перевіряйте джерело, ціну й наявність кожної позиції.",
            links: [
              {
                label: "Відкрити Merchant Center",
                href: "https://merchants.google.com/mc/overview?a=5920723551",
              },
              {
                label: "Товари у фіді",
                href: "https://caviar.net.ua/feeds/google-merchant-ua.xml",
              },
            ],
          },
          {
            id: "business-profile",
            title: "Профіль компанії в Google",
            summary: "Картка Ukrainian Caviar Berry в Пошуку й на Картах",
            help: "Перегляньте картку, контакти й відгуки. Щоб редагувати дані, увійдіть в акаунт Google з доступом до профілю.",
            links: [
              {
                label: "Переглянути картку компанії",
                href: "https://www.google.com/search?kgmid=/g/11f37vnm7n&q=Ukrainian+Caviar+Berry",
              },
            ],
          },
        ],
      },
      {
        title: "Маркетплейси",
        widgets: [
          {
            id: "prom",
            title: "Prom і Bigl",
            summary: "Спільний каталог із синхронізацією з Prom на Bigl",
            help: "Оновлюйте товари в кабінеті Prom. За двома посиланнями нижче можна перевірити, як покупці бачать магазин на кожному майданчику.",
            links: [
              {
                label: "Кабінет продавця Prom",
                href: "https://my.prom.ua/cms/",
              },
              {
                label: "Магазин на Prom",
                href: "https://prom.ua/ua/c4258728-ukrainian-caviar-berry.html",
              },
              {
                label: "Магазин на Bigl",
                href: "https://bigl.ua/s4258728-ukrainian-caviar-berry",
              },
            ],
          },
          {
            id: "rozetka",
            title: "Rozetka",
            summary: "Поки не підключено",
            help: "Підключення очікує на погодження. Після запуску тут з’явиться посилання на магазин.",
            links: [],
          },
        ],
      },
    ],
    widgets: [
      {
        id: "account",
        title: "Технічний акаунт",
        summary: "Власник інфраструктури проєкту",
        help: "На цей акаунт оформлені Firebase, Cloudinary, GitHub і Vercel. Входьте в ці чотири кабінети саме з нього, інакше можна втратити доступ. Домен, пошта й платіжні сервіси оформлені окремо.",
        links: [
          {
            label: "acipenserfish@gmail.com",
            href: "mailto:acipenserfish@gmail.com",
          },
        ],
      },
      {
        id: "firebase",
        title: "База даних і вхід",
        summary: "Замовлення, клієнти, заявки, каталог",
        help: "Тут же авторизація персоналу через Google. Два окремі проєкти: робочий обслуговує справжній сайт, тестовий — перевірки розробника. Дані між ними не перетікають.",
        links: [
          {
            label: "Робочий проєкт",
            href: "https://console.firebase.google.com/project/caviar-berry-prod/overview",
          },
          {
            label: "Тестовий проєкт",
            href: "https://console.firebase.google.com/project/caviar-berry-dev/overview",
          },
        ],
      },
      {
        id: "cloudinary",
        title: "Фото товарів",
        summary: "Знімки з адмінки",
        help: "Сховище знімків, які персонал завантажує в картки товарів і наборів. Фіксовані редакційні фото вітрини лежать у коді й сюди не потрапляють.",
        links: [
          {
            label: "Кабінет Cloudinary",
            href: "https://console.cloudinary.com/app/c-e33e46848a7bd1efd882177ff49a0f/home/dashboard",
          },
        ],
      },
      {
        id: "vercel",
        title: "Хостинг сайту",
        summary: "Сайт, адмінка, запуски",
        help: "Сам сайт і адмінпанель працюють тут; тут же журнали запусків і змінні середовища. Робоче й тестове середовища — окремі проєкти з окремими змінними. Зміна змінної діє після повторного запуску.",
        links: [
          { label: "Кабінет Vercel", href: "https://vercel.com/dashboard" },
        ],
      },
      {
        id: "github",
        title: "Код проєкту",
        summary: "Історія версій і джерело запусків",
        help: "Код зберігається з повною історією змін, тому будь-яку зміну можна відкотити. Робоча гілка запускає робочий сайт, тестова — тестовий.",
        links: [
          {
            label: "Організація на GitHub",
            href: "https://github.com/caviar-berry-org",
          },
        ],
      },
      {
        id: "hostpro",
        title: "Домен і пошта",
        summary: "caviar.net.ua і скриньки",
        help: "Домен і пошта обслуговуються тут, а сторінки сайту віддає Vercel. Тому поштові записи домену лишаються на цьому хостингу й не змінюються разом із сайтом. Тут же хостинг попереднього сайту.",
        links: [
          {
            label: "Кабінет HostPro",
            href: "https://billing.hostpro.ua/clientarea.php?action=productdetails&id=309145",
          },
        ],
      },
      {
        id: "mono",
        title: "Оплата карткою",
        summary: "Plata by mono",
        help: "Оплату підтверджує сам банк: адмінка ніколи не позначає замовлення оплаченим самостійно. У кабінеті видно платежі й повернення; повернення оформлюється тільки там.",
        links: [
          { label: "Інтернет-банк mono", href: "https://web.monobank.ua/" },
          {
            label: "Документація оплат",
            href: "https://api.monobank.ua/docs/acquiring.html",
          },
        ],
      },
      {
        id: "nova-poshta",
        title: "Доставка",
        summary: "Міста, відділення, накладні",
        help: "Довідник міст і відділень у замовленні та звірка номера накладної. Накладні створює персонал у кабінеті; адмінка лише підказує, чи існує введений номер.",
        links: [
          { label: "Кабінет Нової пошти", href: "https://new.novaposhta.ua/" },
        ],
      },
    ],
  },
} as const;
