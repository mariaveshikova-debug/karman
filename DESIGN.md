# Дизайн-система «Кармана» · КТ-2

Светлый фон, синие информационные акценты и жёлтая основная кнопка сохраняют фирменную палитру «Кармана». На главной доступная сумма остаётся первым показателем. Последовательность блоков следует вайрфрейму V2. [Токены и ассеты UI-кита в Figma](https://www.figma.com/design/jWMYmnjczf0J8U2VT4mj6q/?node-id=228-131) · [Button](https://www.figma.com/design/jWMYmnjczf0J8U2VT4mj6q/?node-id=233-523) · [Error Message](https://www.figma.com/design/jWMYmnjczf0J8U2VT4mj6q/?node-id=40000021-191)

Локальные материалы для сверки. [Токены](docs/design/ui-kit-tokens.png) · [Button](docs/design/ui-kit-button.png) · [Вайрфрейм V2](docs/design/home-v2.png) · [Мудборд](docs/design/moodboard.png)

## Токены

Значения живут в `@theme static` в `app/globals.css`. Используй `var(--…)` в CSS и именованные классы Tailwind, например `bg-surface`, `text-body`, `rounded-card` и `gap-ui-16`. Значения в px ниже приведены для базовых 16 px. «Веб» обозначает токен приложения без отдельной переменной или стиля в UI-ките.

| Токен CSS | Значение | Стиль в UI-ките |
| --- | --- | --- |
| `--color-background` | `#F9FDFF` | Figma Variable `background` |
| `--color-primary` | `#5E7BBF` | Figma Variable `primary` |
| `--color-accent` | `#FEF785` | Figma Variable `accent`, заливка Button / Default |
| `--color-button-ink` | `#202124` | Figma Variable `text-primary`, текст Button / Default и pressed |
| `--color-accent-pressed` | `#E5D95F` | Заливка Button / pressed. В веб также применяется при наведении |
| `--color-button-disabled` | `#E5E7EB` | Заливка Button / Disabled |
| `--color-on-button-disabled` | `#9CA3AF` | Текст Button / Disabled |
| `--color-primary-hover`, `--color-on-primary` | `#4664A4`, `#FFFFFF` | Веб, взаимодействие и текст на тёмной заливке |
| `--color-primary-ink`, `--color-primary-soft`, `--color-primary-line` | `#203B70`, `#EAF0FF`, `#D2DEF6` | Веб, текст, фон и контур синего информационного блока |
| `--color-accent-soft`, `--color-accent-line` | `#FFFCCB`, `#E9DF75` | Веб, фон и контур жёлтой карточки |
| `--color-surface`, `--color-canvas` | `#FFFFFF`, `#EDF2FA` | Веб, поверхность карточек и фон за оболочкой |
| `--color-muted`, `--color-line` | `#EDF1F7`, `#DCE4EF` | Веб, приглушённый фон и разделители |
| `--color-ink`, `--color-secondary` | `#20242C`, `#505D70` | Веб, основной и вторичный текст |
| `--color-disabled`, `--color-on-disabled` | `#E4E7EC`, `#556175` | Веб, неактивное действие навигации |
| `--color-danger`, `--color-success` | `#A52121`, `#276445` | Веб, семантические цвета обратной связи |
| `--spacing-ui-8` | `0.5rem` (8 px) | Figma Variable `spacing-8`, вертикальный отступ Button |
| `--spacing-ui-16` | `1rem` (16 px) | Figma Variable `spacing-16`, горизонтальный отступ Button и шаг между блоками |
| `--spacing-ui-24` | `1.5rem` (24 px) | Figma Variable `spacing-24` |
| `--spacing-ui-32` | `2rem` (32 px) | Веб, вертикальные поля карточки состояния |
| `--spacing-ui-2/4/6/10/12/14/20` | 2, 4, 6, 10, 12, 14 и 20 px в rem | Веб, существующие плотные отступы главной |
| `--spacing-field-inset` | `0.7rem` | Веб, внутренний отступ поля |
| `--spacing-control-sm/md/lg` | `2.25rem`, `2.75rem`, `3rem` (36, 44, 48 px) | Веб, минимальная высота кнопки. Высота образца Button — 45 px |
| `--container-pocket` | `36rem` (576 px) | Веб, предельная ширина оболочки |
| `--container-pocket-form` | `20rem` (320 px) | Веб, предельная ширина короткой формы в карточке состояния |
| `--radius-action` | `1rem` (16 px) | Радиус Button / Default, pressed и Disabled |
| `--radius-control`, `--radius-card`, `--radius-shell`, `--radius-round` | `0.75rem`, `1rem`, `1.5rem`, `9999px` | Веб, поля, карточки, оболочка и круг |
| `--shadow-card` | `0 3px 12px rgb(32 59 112 / 0.04)` | Веб, карточка |
| `--shadow-shell` | `0 18px 52px rgb(32 59 112 / 0.09)` | Веб, оболочка на широком экране |
| `--font-sans` | `Arial, sans-serif` | Веб, системный шрифт. В текстовых стилях Figma используется Inter |
| `--text-pocket-amount`, `--leading-amount`, `--tracking-amount` | `clamp(2.375rem, 8vw, 3.25rem)`, `1.1`, `-0.04em` | Роль `typography/amount` (Inter Semi Bold 40 px). На веб размер адаптивный, насыщенность 700 |
| `--text-pocket-page`, `--text-title`, `--text-pocket-heading` | `clamp(1.75rem, 5vw, 2rem)`, `1.5rem`, `1.25rem` | Роль `typography/heading` (Inter Semi Bold 24 px), веб-уровни заголовков |
| `--text-caption`, `--text-body` | `0.875rem`, `1rem` | Роль `typography/body` (Inter Regular 14 px). Веб-кнопка использует 16 px, образец Button — 24 px |
| `--text-display`, `--text-pocket-label`, `--text-pocket-small`, `--text-pocket-nav` | `clamp(2rem, 5vw, 3.6rem)`, `1.0625rem`, `0.8125rem`, `0.75rem` | Веб, крупный заголовок, подпись показателя, мелкий текст и навигация |
| `--font-weight-normal/semibold/bold` | `400`, `600`, `700` | 400 и 600 соответствуют Regular и Semi Bold в текстовых стилях, 700 используется на веб |
| `--leading-page/heading/label/description`, `--tracking-wordmark` | `1.15`, `1.2`, `1.3`, `1.4`, `0.12em` | Веб, высота строки и трекинг текстового логотипа |

## Применение

- Собирай экраны из общей оболочки `PocketShell`, кнопок `Button`, навигации `PocketNavigation`, иконок `PocketIcon` и поверхности `.pocket-panel`. Общие стили лежат в `app/pocket-ui.css`, стили финансового обзора — в `app/my-pocket.css`. Контурные SVG используют сетку 24 × 24, штрих 1,75 и скруглённые концы. Иконки наследуют цвет контекста. Исходники лежат в `public/assets/icons/`, логотип — в `public/assets/brand/karman.svg`.
- Оставляй одно основное жёлтое действие на экран или форму. Навигация использует ссылки, отправка и повтор запроса — кнопки. Текущий раздел обозначается `aria-current="page"`; фокус с клавиатуры визуально различим.
- Проектируй все экраны КТ-2 в мобильном формате. До `37rem` (592 px) оболочка занимает всю ширину окна. От этого порога на планшете и компьютере она центрируется и ограничивается токеном `--container-pocket` (576 px). Сохраняй порядок чтения, нижнюю навигацию и перенос текста без горизонтальной прокрутки на 375, 768 и 1440 px.
- На «Моём кармане» карточки «Можно потратить» и «Всего денег» идут друг за другом на любой ширине. Доступная сумма остаётся первой в визуальном порядке и в разметке. Между основными блоками сохраняется отступ 16 px.
- В форме «Записать расход» используй видимые подписи полей, основное действие и обратную связь рядом с формой. При ошибке сохраняй введённые значения и давай повторить отправку. В «Истории операций» выводи название, категорию, дату и сумму в повторяемых строках. Для сумм используй табличные цифры.
- На экранах с данными предусмотри `loading`, `empty`, `error` и `success`. Загрузка сопровождается текстом, пустой экран предлагает следующий шаг, ошибка содержит понятное действие для восстановления. Для формы покажи результат отправки текстом. Используй `Error Message` как ориентир для заголовка, описания и действия повтора.

## Запреты

1. Запрещены прямые значения цветов, размеров текста, радиусов и теней в компонентах и их стилях, включая произвольные классы Tailwind с такими значениями.
2. Запрещены локальные числовые отступы и параметры типографики. Прежде чем добавить значение в `@theme`, проверь существующую шкалу.
3. Запрещено обозначать ошибки, успех или выбранное состояние только цветом. Добавляй текст и подходящую семантику.
4. Запрещено делать интерактивные элементы из неинтерактивной разметки или скрывать видимый фокус клавиатуры.
