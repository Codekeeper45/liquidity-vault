# Liquidity Vault

Хранилище ликвидности на Solana. Вкладчик вносит один токен A и получает долю в концентрированной позиции Raydium CLMM, которой управляет администратор. Программа на Anchor хранит токены на счетах PDA, выпускает share-токены и вызывает Raydium через CPI.

Групповой проект курса Solana Builders, AlmaU, 2026. Работает в Solana Devnet, токены тестовые.

- Сайт: [vault.kazus.kz](https://vault.kazus.kz)
- Программа: [`EGrtYqUVMoRxGbQj6YT5KhYNTdNQsybBjidq8zVJiahQ`](https://explorer.solana.com/address/EGrtYqUVMoRxGbQj6YT5KhYNTdNQsybBjidq8zVJiahQ?cluster=devnet)
- Состояние хранилища (`VaultState`): [`EkBXz7M3sWLqxFfbW5D19xe3ANU6xqijLVerPJPE4cCh`](https://explorer.solana.com/address/EkBXz7M3sWLqxFfbW5D19xe3ANU6xqijLVerPJPE4cCh?cluster=devnet)
- Пул Raydium CLMM: [`5d9XKBYg3VJkZjYsyCpWyfTht8KTipWLRhnPgDPrUMac`](https://explorer.solana.com/address/5d9XKBYg3VJkZjYsyCpWyfTht8KTipWLRhnPgDPrUMac?cluster=devnet)
- План показа: [web/DEMO.md](web/DEMO.md)

## Какую задачу решает

Чтобы зарабатывать комиссии в пуле с концентрированной ликвидностью (CLMM), обычному пользователю нужны два токена в точной пропорции, выбранный диапазон тиков и постоянный контроль курса: как только цена выходит за границы, комиссии перестают начисляться.

Liquidity Vault сводит это к одному вкладу в токене A. Доли считает программа на Solana, позицией управляет администратор в пределах одного жёстко заданного пула, а все операции и балансы проверяются публично в Solana Explorer.

## Команда

| Участник | Роль | Зона ответственности | Код для ревью |
|---|---|---|---|
| Эмир Яппаров | Тимлид, интеграция | Архитектура PDA и CPI, сборка, деплой, сайт. На Demo Day проводит живой показ | [`clmm()` в lib.rs](program/programs/simple_vault/src/lib.rs#L515-L552), [deploy-vault.mjs](scripts/deploy-vault.mjs) |
| Тимур Долинин | Продукт и интерфейс | Проблема и сценарий вкладчика, подключение кошелька, проверка сети, порядок подписей | [app.jsx](web/app.jsx), [vault-client.mjs](web/vault-client.mjs), [polyfill.mjs](web/polyfill.mjs) |
| Вячеслав Терехов | Учёт долей | `VaultState`, `UserCard`, расчёт долей в `u128`, вклад и вывод | [`deposit` и `withdraw` в lib.rs](program/programs/simple_vault/src/lib.rs#L45-L182) |
| Владислав Ровнов | Raydium CLMM | Токены A и B, пул, диапазоны, обмен, комиссии, ребалансировка | [инструкции стратегии в lib.rs](program/programs/simple_vault/src/lib.rs#L183-L231), [create-pool.mjs](scripts/create-pool.mjs), [seed-liquidity.mjs](scripts/seed-liquidity.mjs) |
| Руслан Казымов | Тестирование и безопасность | Сценарии отказа, проверка прав, ограничения и план развития | [проверки `Strategy` в lib.rs](program/programs/simple_vault/src/lib.rs#L480-L501), [vault.ts](program/tests/vault.ts), [verify.mjs](scripts/verify.mjs), [test_live.py](web/test_live.py) |
| Арсен Рамазанов | Экономика и риски | Источник дохода, комиссии пула, непостоянная потеря. На Demo Day объясняет сложность позиции и риски | Код не закреплён, материал: [Ограничения прототипа](#ограничения-прототипа) |

Таблица показывает распределение зон ответственности команды на защите и код-ревью. Репозиторий ведёт и интегрирует Эмир Яппаров.

## Архитектура

```text
mint A
  └── VaultState PDA ["vault", mint_a]              администратор, учёт токенов и долей, текущая позиция
        ├── хранилище A PDA ["vault_tokens", mint_a]
        ├── счёт B (ATA для mint B)
        ├── Share Mint PDA ["share_mint", mint_a]
        ├── UserCard PDA ["user_card", vault, user] одна на вкладчика
        └── NFT позиции Raydium (Token-2022)
```

Доли выпускаются по текущему курсу (первый вклад 1:1, целочисленное деление в `u128` округляет вниз в пользу хранилища):

```text
вклад:  shares = amount × total_shares / total_tokens
вывод:  tokens = shares × total_tokens / total_shares
```

| Инструкция | Подписывает | Что делает |
|---|---|---|
| `initialize_vault` | администратор | Создаёт `VaultState`, хранилище A и `Share Mint` |
| `create_user_card` | вкладчик | Создаёт карточку вкладчика (`UserCard`) |
| `deposit` | вкладчик | Принимает Token A и выпускает доли |
| `withdraw` | вкладчик | Сжигает доли и выдаёт Token A от имени PDA |
| `swap` | администратор | Обменивает A и B через фиксированный пул Raydium с защитой `min_out` |
| `open_position` | администратор | Открывает позицию CLMM, NFT позиции принадлежит `VaultState` |
| `collect_fees` | администратор | Собирает накопленные комиссии (`decrease_liquidity` с нулём) |
| `remove_liquidity` | администратор | Возвращает A и B в хранилище |
| `close_position` | администратор | Закрывает позицию (в одной транзакции с `remove_liquidity`) |

Вклад и вывод закрыты (`StrategyActive`), пока открыта позиция или на счёте B есть ненулевой остаток.

## Проверка в Devnet

Полный цикл через веб-интерфейс (22 декабря 2026):

| Шаг | Инструкция | Токен A в хранилище | Транзакция |
|---|---|---|---|
| Вклад 1 A | `deposit` | 77,35 → 78,35 | [5Rey7u…](https://explorer.solana.com/tx/5Rey7umFgty95yVLaLrgz4u4HJqgNfPr2XLtWeqDwSpRFYT7FqCzNFUXaHnYx1aGpNZUY9MLUhxL3k4a1ZV1NQcL?cluster=devnet) |
| Обмен 5 A на B | `swap` | 78,35 → 73,35 | [gBWJkQ…](https://explorer.solana.com/tx/gBWJkQhAESXU4gMMRiAXewQet8yuR1NngMKkP6WFARH9KdzFb7Tbqjb7m3WW5kgQrhgX3CGBaBa6nGJojnaW6PS?cluster=devnet) |
| Открытие позиции | `open_position` | 73,35 → 71,88 | [W1BD8H…](https://explorer.solana.com/tx/W1BD8HAEGKM2wDnwya1X89tJWTzDEaynqquGzwVGLuyo2S8KWZqB1zxeScZA9rrMEAkCfZ66MveBm5GuEgE4Gqf?cluster=devnet) |
| Сбор комиссий | `collect_fees` | 71,88 | [5qhgfr…](https://explorer.solana.com/tx/5qhgfrbyeErn782VkUBJYWErNnVSbmSMUdweiQ2rkQyeb2TBUkxqWnZx298N2MNPY9bzkbj18JWArZBtywsycatR?cluster=devnet) |
| Закрытие позиции | `remove_liquidity`, `close_position` | 71,88 → 73,35 | [H6Mov1…](https://explorer.solana.com/tx/H6Mov1ptrUeQiEQLkwPheY8B99crR7FxcfATyyXzaMUr6udjvfJDSnj2FXS8DqFQc1HQNfBQvSWopLWmVv7cQfz?cluster=devnet) |
| Обмен B на A | `swap` | 73,35 → 78,32 | [62jRyj…](https://explorer.solana.com/tx/62jRyjZYttijT4CnACDzz436sT88NSxQ8TvuBpbca2P5vwzzxMm8izC4a5zJAbmSEEAsmidEZ8is7bo8YWzyG1u9?cluster=devnet) |
| Вывод 0,5 доли | `withdraw` | 78,32 → 77,82 | [3H4soA…](https://explorer.solana.com/tx/3H4soAkQCCkCDxJwKPauXWYncG66DZjCBheTU1Az1dRbneha22t3b35896vfFqxi13KPmDGkT8MFy4oGjaneid9M?cluster=devnet) |

В этом прогоне комиссий не было, потому что в тестовом пуле за время показа никто не торговал. В проверочном прогоне после трёх обменов хранилище [собрало](https://explorer.solana.com/tx/3GzSHd1pJq3Nj5jeUNSH6FarxJLuc8aYv9vmxELbyKBb8BbjcDYYWrQds3s6oiRLbzs8vKw7vji1SDDFHLwQ1VrC?cluster=devnet) 0,000907 A и 0,000259 B.

Проверены и отказы: [завышенный минимум](https://explorer.solana.com/tx/3qTuiHcrUk2HUnKpSd6JKpTHQNms4bLz7dbVzuMbY2oEDFVJCmEhgbTKr4hhmX4vqQUGcTWWqoSJ2KEMFQPnvLHd?cluster=devnet) отклоняет Raydium (`TooLittleOutputReceived`), [обмен без прав администратора](https://explorer.solana.com/tx/W82bbmx7vG6ubKCNuvj8P2PDpepwG1az8RaxoSaYN5sDo584icbUUWmFTQAQRmk6QDFaW4Q7XWEriwNoWM4di8Q?cluster=devnet) отклоняет контракт (`ConstraintHasOne`).

## Запуск и проверки

Веб-интерфейс (нужны Node.js, Python 3 и Phantom / Solflare в режиме Devnet):

```sh
npm ci
npm run build
python3 web/server.py
```

Откройте `http://127.0.0.1:18843/`. Интерфейс принимает только Solana Devnet (`DEVNET_GENESIS`) и не поддерживает Mainnet.

Проверки без кошелька (из корня репозитория):

```sh
npm test        # проверяет, что клиент принимает Devnet и отклоняет Mainnet
npm run verify  # сверяет пул, токены, комиссию и позицию с сетью Solana Devnet
```

Сборка смарт-контракта на Rust / Anchor (из папки `program`):

```sh
cd program
cargo build --locked --target sbpf-solana-solana --release
```

В `program/tests/vault.ts` находятся 12 сценариев Anchor для вклада и вывода. В `web/test_live.py` — браузерный E2E-прогон полного цикла в Devnet на Playwright. Приватные ключи в репозиторий не добавляются.

## Ограничения прототипа

- Стратегией и обновлением программы (`upgrade authority`) управляет один ключ. Для работы с реальными средствами нужны мультиподпись, задержка обновлений (`timelock`) и аудит.
- При открытой позиции вывести токены нельзя — нужны частичное закрытие и аварийный выход.
- Допуск 1% при обмене рассчитывает клиент, а контракт проверяет только `min_out > 0`. Нужна ончейн-проверка по оракулу.
- Ребалансировку администратор выполняет вручную.
- Около 0,033 SOL возвращённого залога от закрытых позиций оседает на `VaultState` — для продакшена нужна инструкция возврата SOL.

Доход не гарантирован: при сильном движении цены непостоянная потеря может превысить комиссии.

## Структура репозитория

| Папка | Содержание |
|---|---|
| [program](program) | Смарт-контракт `simple_vault` (Rust / Anchor 0.31.1) и 12 тестов (`tests/vault.ts`) |
| [web](web) | Веб-интерфейс ([vault.kazus.kz](https://vault.kazus.kz)) на React 19 + Meta Astryx, браузерный клиент и Playwright E2E |
| [scripts](scripts) | Скрипты создания пула Raydium, деплоя, прогона стратегии и сетевой верификации |
| [evidence](evidence) | Публичные адреса и подтверждённые подписи транзакций в Solana Devnet |

Стек: Rust, Anchor 0.31.1, Raydium SDK v2, `@solana/web3.js`, React 19, Astryx.
