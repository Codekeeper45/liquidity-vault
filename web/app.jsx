import './polyfill.mjs';
import '@fontsource-variable/onest';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import './styles.css';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { AppShell } from '@astryxdesign/core/AppShell';
import { TopNav } from '@astryxdesign/core/TopNav';
import { Card } from '@astryxdesign/core/Card';
import { Heading } from '@astryxdesign/core/Heading';
import { Text } from '@astryxdesign/core/Text';
import { Code } from '@astryxdesign/core/Code';
import { Badge } from '@astryxdesign/core/Badge';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Banner } from '@astryxdesign/core/Banner';
import { Divider } from '@astryxdesign/core/Divider';
import { Button } from '@astryxdesign/core/Button';
import { Field } from '@astryxdesign/core/Field';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TabList, Tab } from '@astryxdesign/core/TabList';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { VStack } from '@astryxdesign/core/Stack';
import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Check,
  CircleHelp,
  ArrowDown,
  Coins,
  Copy,
  ExternalLink,
  Layers,
  Moon,
  RefreshCw,
  Sun,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import {
  ADDRESSES,
  EVIDENCE_TXS,
  TICK_SPACING,
  TRADE_FEE_RATE,
  assertDevnetNetwork,
  computeSharePriceRaw,
  detectWalletProvider,
  estimateDepositShares,
  estimateWithdrawTokens,
  executeAdminAction,
  executeUserAction,
  explorerAddressUrl,
  explorerTxUrl,
  fetchDashboardSnapshot,
  fetchUserCardHistory,
  fetchVaultState,
  formatAmount,
  getWalletAddress,
  isPositionActive,
  parseTokenAmount,
  shortAddress,
  subscribeVaultChanges,
  tickToPrice,
} from './vault-client.mjs';

const ACTION_LABELS = {
  deposit: 'Депозит A',
  withdraw: 'Вывод долей',
  swap: 'Обмен Raydium CPI',
  open: 'Открытие позиции',
  fees: 'Сбор комиссий',
  close: 'Закрытие позиции',
};

// Shared accessible Copy Invoker Command handler (follows modern-web-guidance copy-button guide)
const copyTimers = new WeakMap();
let lastCopyAnnouncement = '';

function reportCopyState(button, ok) {
  const tip = button.nextElementSibling;
  clearTimeout(copyTimers.get(button));
  button.removeAttribute('data-copied');
  button.removeAttribute('data-failed');
  let message = ok ? 'Скопировано' : 'Ошибка копирования';
  if (message === lastCopyAnnouncement) {
    message += '\u00A0';
  }
  lastCopyAnnouncement = message;
  if (tip) tip.textContent = '';
  void button.offsetWidth;
  button.setAttribute(ok ? 'data-copied' : 'data-failed', '');
  requestAnimationFrame(() => {
    if (tip) tip.textContent = message;
  });
  copyTimers.set(
    button,
    setTimeout(() => {
      button.removeAttribute('data-copied');
      button.removeAttribute('data-failed');
      if (tip) tip.textContent = '';
    }, 2000),
  );
}

async function performCopyFromTarget(button, target) {
  const text = target.matches('input, textarea') ? target.value : target.textContent.trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    reportCopyState(button, true);
  } catch {
    reportCopyState(button, false);
  }
}

let copyListenersRegistered = false;
function ensureCopyCommandListeners() {
  if (copyListenersRegistered) return;
  copyListenersRegistered = true;
  if ('CommandEvent' in window) {
    document.addEventListener(
      'command',
      (event) => {
        if (event.command === '--copy' && event.source && event.target) {
          performCopyFromTarget(event.source, event.target);
        }
      },
      true,
    );
  } else {
    document.addEventListener('click', (event) => {
      if (event.defaultPrevented) return;
      const button = event.target.closest('button[command="--copy"]');
      if (!button) return;
      const targetId = button.getAttribute('commandfor');
      const target = targetId ? document.getElementById(targetId) : null;
      if (target) performCopyFromTarget(button, target);
    });
  }
}

function CopyButton({ value, ariaLabel }) {
  const targetId = useId();
  return (
    <span className="copy-wrap">
      <span id={targetId} className="sr-copy-source">
        {value}
      </span>
      <button
        type="button"
        className="copy-btn"
        command="--copy"
        commandfor={targetId}
        aria-label={ariaLabel}
      >
        <span className="copy-icon-copy" aria-hidden="true">
          <Copy size={14} />
        </span>
        <span className="copy-icon-check" aria-hidden="true">
          <Check size={14} />
        </span>
      </button>
      <span className="copy-tip" role="status" />
    </span>
  );
}

function AddressValue({ address, label }) {
  return (
    <span className="address-row-val">
      <Code size="inherit">{shortAddress(address, 6, 4)}</Code>
      <CopyButton value={address} ariaLabel={`Скопировать адрес: ${label}`} />
      <a
        className="icon-link-btn"
        href={explorerAddressUrl(address)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Открыть в Solana Explorer: ${label}`}
        title="Открыть в Solana Explorer"
      >
        <ExternalLink size={14} aria-hidden="true" />
      </a>
    </span>
  );
}

function VaultEmblem() {
  return (
    <span className="brand-logo" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
        <path
          d="M4.5 7.75L12 3.5l7.5 4.25v8.5L12 20.5l-7.5-4.25v-8.5z"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M8.5 12L12 10l3.5 2-3.5 2-3.5-2z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

function TickRangeVisualizer({ tickCurrent, widthText, activePosition }) {
  const width = Number(widthText);
  const validWidth =
    Number.isSafeInteger(width) &&
    width >= TICK_SPACING &&
    width <= 10000 &&
    width % TICK_SPACING === 0;

  const hasPool = tickCurrent != null;
  const center = hasPool ? Math.floor(tickCurrent / TICK_SPACING) * TICK_SPACING : 0;
  const displayLower = activePosition
    ? activePosition.tickLower
    : validWidth
      ? center - width
      : center - 600;
  const displayUpper = activePosition
    ? activePosition.tickUpper
    : validWidth
      ? center + width
      : center + 600;

  const halfSpan = Math.max(
    Math.abs((tickCurrent ?? 0) - displayLower),
    Math.abs(displayUpper - (tickCurrent ?? 0)),
    600,
  ) * 1.45;
  const minAxis = (tickCurrent ?? 0) - halfSpan;
  const maxAxis = (tickCurrent ?? 0) + halfSpan;
  const axisRange = Math.max(1, maxAxis - minAxis);
  const toPct = (tick) => Math.max(0, Math.min(100, ((tick - minAxis) / axisRange) * 100));

  const leftPct = toPct(displayLower);
  const rightPct = toPct(displayUpper);
  const currentPct = toPct(tickCurrent ?? 0);

  return (
    <div className="tick-viz">
      <div className="tick-viz-head">
        <Text type="label" size="sm">
          {activePosition ? 'Активный диапазон позиции' : 'Предпросмотр диапазона тиков'}
        </Text>
        <Badge
          variant={activePosition ? (activePosition.inRange ? 'green' : 'orange') : validWidth ? 'teal' : 'red'}
          label={
            activePosition
              ? activePosition.inRange
                ? 'Цена в диапазоне'
                : 'Цена вне диапазона'
              : validWidth
                ? `Тики [${displayLower}, ${displayUpper}]`
                : `Ширина кратна ${TICK_SPACING}`
          }
        />
      </div>

      <div className="tick-track" role="img" aria-label={`Диапазон тиков от ${displayLower} до ${displayUpper}, текущий тик ${tickCurrent ?? 'неизвестен'}`}>
        <div className="tick-grid-lines" />
        <div
          className="tick-band"
          style={{
            left: `${leftPct}%`,
            width: `${Math.max(4, rightPct - leftPct)}%`,
          }}
        />
        {hasPool ? <div className="tick-marker" style={{ left: `${currentPct}%` }} /> : null}
      </div>

      <div className="tick-scale-row">
        <div className="tick-scale-col">
          <Text type="supporting" color="secondary">
            Мин. цена (тик {displayLower})
          </Text>
          <span className="mono">{tickToPrice(displayLower).toFixed(4)} B/A</span>
        </div>
        <div className="tick-scale-col tick-scale-col--center">
          <Text type="supporting" color="secondary">
            Текущая ({hasPool ? `тик ${tickCurrent}` : 'загрузка'})
          </Text>
          <span className="mono">
            {hasPool ? `${tickToPrice(tickCurrent).toFixed(4)} B/A` : '—'}
          </span>
        </div>
        <div className="tick-scale-col tick-scale-col--end">
          <Text type="supporting" color="secondary">
            Макс. цена (тик {displayUpper})
          </Text>
          <span className="mono">{tickToPrice(displayUpper).toFixed(4)} B/A</span>
        </div>
      </div>
    </div>
  );
}

function TokenRow({ tone, glyph, name, sub, value, valueSub }) {
  return (
    <li className="token-row">
      <span className={`token-icon token-icon--${tone}`} aria-hidden="true">
        {glyph}
      </span>
      <span className="token-main">
        <span className="token-name">{name}</span>
        <span className="token-sub">{sub}</span>
      </span>
      <span className="token-end">
        <span className="token-name">{value}</span>
        {valueSub ? <span className="token-sub">{valueSub}</span> : null}
      </span>
    </li>
  );
}

function formatDisplayAmount(n) {
  const plain = formatAmount(n);
  const [intPart, decPart] = plain.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
  return `${grouped}.${decPart}`;
}

function GuideDialog({ dialogRef, sharePriceText, vaultAText, totalSharesText, onClose }) {
  const [guideTab, setGuideTab] = useState('overview');

  const handleBackdropClick = (e) => {
    if (e.target === dialogRef.current) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="guide-dialog"
      aria-labelledby="guide-dialog-title"
      onClick={handleBackdropClick}
    >
      <div className="guide-dialog-surface">
        <div className="guide-dialog-header">
          <div className="card-title-block">
            <Heading level={2} id="guide-dialog-title">
              Справочник Liquidity Vault
            </Heading>
            <Text type="supporting" color="secondary">
              Принцип работы хранилища, назначение каждой кнопки и ответы по архитектуре Solana.
            </Text>
          </div>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            label="Закрыть справочник"
            icon={<X size={16} />}
            onClick={onClose}
          />
        </div>

        <TabList
          role="tablist"
          value={guideTab}
          onChange={setGuideTab}
          size="sm"
          layout="fill"
        >
          <Tab value="overview" label="Суть и цикл" panelId="guide-panel-overview" />
          <Tab value="buttons" label="Все кнопки" panelId="guide-panel-buttons" />
          <Tab value="faq" label="Архитектура и FAQ" panelId="guide-panel-faq" />
        </TabList>

        <div className="guide-dialog-body">
          {guideTab === 'overview' ? (
            <div id="guide-panel-overview" role="tabpanel" className="guide-section">
              <div className="guide-callout">
                <Text type="label" size="sm">
                  Главная идея простыми словами
                </Text>
                <Text type="supporting" color="secondary">
                  Liquidity Vault — общий смарт-контрактный «котёл» для токена A. Пользователи вносят токен A и получают share-токены (свою долю). Администратор направляет средства в концентрированный пул Raydium CLMM для заработка торговых комиссий (0,25%). Комиссии увеличивают баланс котла, курс 1 доли растёт (сейчас{' '}
                  <span className="mono">{sharePriceText} A</span> при балансе{' '}
                  <span className="mono">{vaultAText} A</span> и{' '}
                  <span className="mono">{totalSharesText}</span> долей), и при выводе пользователь получает больше A.
                </Text>
              </div>

              <Text type="label" size="sm">
                Полный рабочий цикл шаг за шагом
              </Text>
              <ol className="guide-steps">
                <li>
                  <strong>Подключение кошелька.</strong> Подключается Phantom/Solflare в режиме <em>Solana Devnet</em>. Если подключён адрес администратора из <Code size="inherit">VaultState</Code>, автоматически открывается панель Raydium CLMM.
                </li>
                <li>
                  <strong>Депозит токена A (например, 1 A).</strong> Контракт переводит A на PDA-счёт хранилища, при первом вкладе создаёт <Code size="inherit">UserCard</Code> и выпускает пользователю <Code size="inherit">shares</Code> по формуле <Code size="inherit">amount × total_shares / total_tokens</Code>.
                </li>
                <li>
                  <strong>Обмен A → B (например, 5 A).</strong> Чтобы открыть позицию в пуле Raydium, нужны оба токена. Админ запускает <Code size="inherit">swap</Code> через CPI с защитой от проскальзывания 1%. Пока в хранилище есть B, ввод и вывод для вкладчиков блокируются.
                </li>
                <li>
                  <strong>Открытие CLMM-позиции (например, ±600 тиков, ликвидность 50M, лимит 25).</strong> Хранилище вносит A и B в выбранный ценовой диапазон вокруг текущего тика. NFT позиции (Token-2022) принадлежит <Code size="inherit">VaultState PDA</Code>.
                </li>
                <li>
                  <strong>Сбор комиссий.</strong> Инструкция <Code size="inherit">collect_fees</Code> вызывает Raydium с нулевым уменьшением ликвидности и забирает накопленные торговые комиссии в хранилище.
                </li>
                <li>
                  <strong>Закрытие позиции и возврат B → A.</strong> «Закрыть позицию» одной транзакцией выполняет <Code size="inherit">remove_liquidity</Code> + <Code size="inherit">close_position</Code>. Затем кнопкой «Весь остаток B» весь B меняется обратно в A — после этого ввод и вывод снова открыты.
                </li>
                <li>
                  <strong>Вывод долей (например, 0.5 shares).</strong> Контракт сжигает доли пользователя (подпись пользователя) и переводит A из PDA хранилища (подпись программы через CPI).
                </li>
              </ol>
            </div>
          ) : null}

          {guideTab === 'buttons' ? (
            <div id="guide-panel-buttons" role="tabpanel" className="guide-section">
              <div className="guide-list">
                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Подключить кошелёк</Text>
                    <Badge variant="neutral" label="Кошелёк" />
                  </div>
                  <Text type="supporting" color="secondary">
                    Подключает браузерный кошелёк без передачи ключей сайту, загружает балансы A/shares, историю UserCard и проверяет права администратора.
                  </Text>
                </div>

                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Внести (Deposit)</Text>
                    <Badge variant="green" label="Пользователь" />
                  </div>
                  <Text type="supporting" color="secondary">
                    Переводит указанное количество токена A с вашего кошелька в PDA хранилища и выпускает share-токены по текущему курсу. При первом вкладе автоматически создаёт UserCard и ATA.
                  </Text>
                </div>

                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Вывести доли (Withdraw)</Text>
                    <Badge variant="green" label="Пользователь" />
                  </div>
                  <Text type="supporting" color="secondary">
                    Сжигает указанное количество ваших share-токенов (подписываете вы) и возвращает пропорциональную сумму токена A из PDA хранилища (подписывает программа через CPI).
                  </Text>
                </div>

                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Обменять (Swap CPI)</Text>
                    <Badge variant="teal" label="Администратор" />
                  </div>
                  <Text type="supporting" color="secondary">
                    Меняет A → B или B → A из счетов Vault через фиксированный пул Raydium CLMM. Raydium SDK рассчитывает min_out с допуском 1% — при худшей цене транзакция откатывается. Кнопка «Весь остаток B» заполняет точный остаток B для возврата в A.
                  </Text>
                </div>

                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Открыть позицию (Open Position)</Text>
                    <Badge variant="teal" label="Администратор" />
                  </div>
                  <Text type="supporting" color="secondary">
                    Создаёт позицию концентрированной ликвидности вокруг текущего тика пула: [center − полуширина, center + полуширина] (шаг 60 тиков). NFT позиции оформляется на VaultState PDA; «Макс. на токен» ограничивает расход A и B.
                  </Text>
                </div>

                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Собрать комиссии (Collect Fees)</Text>
                    <Badge variant="teal" label="Администратор" />
                  </div>
                  <Text type="supporting" color="secondary">
                    Выводит накопленные комиссии из открытой позиции на счета Vault без её закрытия (decrease_liquidity с параметром liquidity = 0). Если в моменте в пуле не было чужих свопов, на вкладке «Эталон» есть подтверждённый сбор комиссий.
                  </Text>
                </div>

                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Закрыть позицию (Close Position)</Text>
                    <Badge variant="red" label="Администратор" />
                  </div>
                  <Text type="supporting" color="secondary">
                    В одной транзакции выводит всю ликвидность (с защитой 1% slippage) и закрывает NFT/аккаунт позиции. После этого обменяйте остаток B обратно в A, чтобы разблокировать ввод и вывод.
                  </Text>
                </div>

                <div className="guide-item">
                  <div className="guide-item-head">
                    <Text type="label" size="sm">Вкладки «UserCard» / «Эталон» / «Схема PDA»</Text>
                    <Badge variant="neutral" label="Ончейн-проверка" />
                  </div>
                  <Text type="supporting" color="secondary">
                    «UserCard» загружает историю подписей вашей карточки из Devnet (getSignaturesForAddress), «Эталон» открывает 7 подтверждённых транзакций в Explorer, «Схема PDA» показывает дерево владения аккаунтами.
                  </Text>
                </div>
              </div>
            </div>
          ) : null}

          {guideTab === 'faq' ? (
            <div id="guide-panel-faq" role="tabpanel" className="guide-section">
              <div className="guide-list">
                <div className="guide-item">
                  <Text type="label" size="sm">
                    Почему долей выдаётся меньше, чем внесено токенов A?
                  </Text>
                  <Text type="supporting" color="secondary">
                    Если хранилище уже заработало комиссии, на одну долю приходится больше 1 токена A (сейчас {sharePriceText} A). Новый вкладчик покупает доли по актуальному курсу, поэтому не забирает доход тех, кто внёс средства раньше.
                  </Text>
                </div>

                <div className="guide-item">
                  <Text type="label" size="sm">
                    Кто владеет средствами и почему админ не может их украсть?
                  </Text>
                  <Text type="supporting" color="secondary">
                    Все токены A, B и NFT позиции принадлежат PDA-аккаунту VaultState ([&quot;vault&quot;, mint_a]). У PDA нет приватного ключа — распоряжаться им может только код программы Anchor. Администратор может вызывать лишь операции стратегии в одном фиксированном пуле Raydium, а вывести средства на свой адрес не позволяет контракт.
                  </Text>
                </div>

                <div className="guide-item">
                  <Text type="label" size="sm">
                    Зачем при обмене и закрытии задаётся минимум (1% slippage)?
                  </Text>
                  <Text type="supporting" color="secondary">
                    Пока транзакция подтверждается в сети, цена в пуле может сдвинуться. Параметр min_amount_out защищает хранилище: если пул отдаёт меньше заданного минимума, вся транзакция атомарно откатывается.
                  </Text>
                </div>

                <div className="guide-item">
                  <Text type="label" size="sm">
                    Как здесь работает CPI (Cross-Program Invocation)?
                  </Text>
                  <Text type="supporting" color="secondary">
                    Смарт-контракт сам не переписывает балансы SPL-токенов — он вызывает системный Token Program через CPI. При выводе burn долей подписывает пользователь, а transfer токенов A из vault подписывает программа от имени PDA (CpiContext::new_with_signer). В стратегии контракт через CPI вызывает программу Raydium CLMM.
                  </Text>
                </div>

                <div className="guide-item">
                  <Text type="label" size="sm">
                    Почему депозит и вывод блокируются, пока активна позиция или есть токен B?
                  </Text>
                  <Text type="supporting" color="secondary">
                    Пока часть активов находится в позиции CLMM или в токене B, нельзя точно оценить общую стоимость котла в одном токене A без оракула. Блокировка в контракте гарантирует честный расчёт долей; перед выводом админ закрывает позицию и возвращает B в A.
                  </Text>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </dialog>
  );
}

function getInitialThemeMode() {
  try {
    const saved = localStorage.getItem('vault-theme-mode');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function App() {
  const walletRef = useRef(null);
  const busyRef = useRef(false);
  const guideDialogRef = useRef(null);
  const amountRef = useRef(null);
  const adminRef = useRef(null);

  const [themeMode, setThemeMode] = useState(getInitialThemeMode);
  const [snapshot, setSnapshot] = useState(null);
  const [networkVerified, setNetworkVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [activeAction, setActiveAction] = useState(null);

  // User vault form state
  const [amountInput, setAmountInput] = useState('1');
  const [userMode, setUserMode] = useState('deposit');

  // Admin Raydium strategy form state
  const [direction, setDirection] = useState('ab');
  const [swapAmount, setSwapAmount] = useState('1');
  const [widthInput, setWidthInput] = useState('600');
  const [liquidityInput, setLiquidityInput] = useState('250000000');
  const [capInput, setCapInput] = useState('25');

  // UI state
  const [architectureTab, setArchitectureTab] = useState('accounts');
  const [txTab, setTxTab] = useState('session');
  const [wsLive, setWsLive] = useState(false);
  const [cardHistory, setCardHistory] = useState([]);
  const [cardHistoryLoading, setCardHistoryLoading] = useState(false);
  const [statusState, setStatusState] = useState({
    tone: 'neutral',
    text: 'Операций пока не было. Укажите сумму и нажмите «Внести» или «Вывести доли».',
    signature: null,
  });
  const [txHistory, setTxHistory] = useState([]);

  useEffect(() => {
    ensureCopyCommandListeners();
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    try {
      localStorage.setItem('vault-theme-mode', themeMode);
    } catch {
      // ignore
    }
  }, [themeMode]);

  const setStatus = useCallback((tone, text, signature = null) => {
    setStatusState({ tone, text, signature });
  }, []);

  const refreshData = useCallback(async () => {
    const next = await fetchDashboardSnapshot(walletRef.current);
    setSnapshot(next);
    if (next.userCardPda) {
      setCardHistoryLoading(true);
      // Slight delay avoids bursting public Devnet RPC right after getMultipleAccountsInfo
      setTimeout(() => {
        fetchUserCardHistory(next.userCardPda, 8)
          .then((items) => setCardHistory(items))
          .finally(() => setCardHistoryLoading(false));
      }, 300);
    } else {
      setCardHistory([]);
    }
    return next;
  }, []);

  const runTask = useCallback(
    async (taskName, fn) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setActiveAction(taskName);
      let submittedSig = null;
      const trackSig = (sig) => {
        submittedSig = sig;
        setStatus('pending', 'Отправлено, ожидаю подтверждение', sig);
      };
      try {
        await fn(trackSig);
      } catch (err) {
        const sig = err?.signature || submittedSig;
        const message = err?.message || String(err);
        setStatus('error', message, sig);
        if (ACTION_LABELS[taskName] && sig) {
          setTxHistory((prev) => [
            {
              id: `${Date.now()}-${sig.slice(0, 6)}`,
              action: ACTION_LABELS[taskName],
              sig,
              ok: false,
              time: new Date().toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              }),
            },
            ...prev.slice(0, 14),
          ]);
        }
      } finally {
        busyRef.current = false;
        setBusy(false);
        setActiveAction(null);
      }
    },
    [setStatus],
  );

  // Initial load: verify Solana Devnet genesis hash and read live on-chain state
  useEffect(() => {
    runTask('init', async () => {
      await assertDevnetNetwork();
      setNetworkVerified(true);
      await refreshData();
    });
  }, [runTask, refreshData]);

  // Live VaultState subscription via WebSocket onAccountChange
  useEffect(() => {
    if (!networkVerified) return undefined;
    const sub = subscribeVaultChanges(() => {
      if (busyRef.current) return;
      refreshData().catch(() => {});
    });
    setWsLive(sub.active);
    return () => {
      sub.unsubscribe();
      setWsLive(false);
    };
  }, [networkVerified, refreshData]);

  const handleConnect = useCallback(() => {
    runTask('connect', async () => {
      const provider = detectWalletProvider();
      if (!provider?.connect || !provider.signTransaction) {
        throw new Error(
          'Не найден Phantom или Solflare. Откройте страницу в браузере с расширением и выберите Devnet.',
        );
      }
      const res = await provider.connect();
      if (!provider.publicKey && res?.publicKey) {
        provider.publicKey = res.publicKey;
      }
      walletRef.current = provider;
      await refreshData();
      setStatus(
        'success',
        'Кошелёк подключён. Подписывайте только после проверки сети и суммы.',
        null,
      );
    });
  }, [runTask, refreshData, setStatus]);

  const handleRefresh = useCallback(() => {
    runTask('refresh', async () => {
      await assertDevnetNetwork();
      setNetworkVerified(true);
      await refreshData();
    });
  }, [runTask, refreshData]);

  const handleProtocolAction = useCallback(
    (actionName) => {
      runTask(actionName, async (trackSig) => {
        const user = getWalletAddress(walletRef.current);
        if (!user) {
          throw new Error('Сначала подключите кошелёк');
        }
        await assertDevnetNetwork();
        setNetworkVerified(true);
        const vault = await fetchVaultState();
        setStatus('pending', 'Подготовка транзакции', null);

        const onStage = (msg) => setStatus('pending', msg, null);
        let sig;
        if (actionName === 'deposit' || actionName === 'withdraw') {
          sig = await executeUserAction({
            wallet: walletRef.current,
            action: actionName,
            amountText: amountInput,
            vault,
            onSubmitted: trackSig,
            onStage,
          });
        } else {
          sig = await executeAdminAction({
            wallet: walletRef.current,
            action: actionName,
            vault,
            direction,
            swapAmountText: swapAmount,
            widthText: widthInput,
            liquidityText: liquidityInput,
            capText: capInput,
            onSubmitted: trackSig,
            onStage,
          });
        }

        setStatus('success', 'Подтверждено', sig);
        setTxHistory((prev) => [
          {
            id: `${Date.now()}-${sig.slice(0, 6)}`,
            action: ACTION_LABELS[actionName] || actionName,
            sig,
            ok: true,
            time: new Date().toLocaleTimeString('ru-RU', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            }),
          },
          ...prev.slice(0, 14),
        ]);

        try {
          await refreshData();
        } catch {
          setStatus(
            'success',
            'Транзакция подтверждена, балансы можно обновить вручную',
            sig,
          );
        }
      });
    },
    [
      runTask,
      amountInput,
      direction,
      swapAmount,
      widthInput,
      liquidityInput,
      capInput,
      setStatus,
      refreshData,
    ],
  );

  const vault = snapshot?.vault ?? null;
  const posActive = isPositionActive(vault);
  const strategyBlocksUsers = Boolean(vault && (posActive || vault.quote !== 0n));
  const isAdmin = Boolean(snapshot?.isAdmin);

  const sharePriceRaw = useMemo(() => {
    if (!snapshot || !vault) return null;
    const totalTokens = vault.totalTokens || snapshot.vaultBalanceA;
    return computeSharePriceRaw(totalTokens, vault.shares);
  }, [snapshot, vault]);

  // Exact Anchor formula preview for current amount input
  const amountPreview = useMemo(() => {
    if (!snapshot || !vault) return { valid: false, error: null, depositShares: null, withdrawA: null };
    const trimmed = amountInput.trim();
    if (!trimmed) return { valid: false, error: null, depositShares: null, withdrawA: null };
    try {
      const parsed = parseTokenAmount(trimmed);
      const totalTokens = vault.totalTokens || snapshot.vaultBalanceA;
      return {
        valid: true,
        error: null,
        depositShares: estimateDepositShares(parsed, totalTokens, vault.shares),
        withdrawA: estimateWithdrawTokens(parsed, totalTokens, vault.shares),
      };
    } catch (e) {
      return { valid: false, error: e.message, depositShares: null, withdrawA: null };
    }
  }, [amountInput, snapshot, vault]);

  const balancesSummaryText = useMemo(() => {
    if (!snapshot || !vault) return 'Загрузка…';
    const basePart = `В хранилище: ${formatAmount(snapshot.vaultBalanceA)} A, ${formatAmount(snapshot.vaultBalanceB)} B. Выпущено долей: ${formatAmount(vault.shares)}.`;
    if (snapshot.user) {
      return `${basePart} У вас: ${formatAmount(snapshot.userBalanceA)} A и ${formatAmount(snapshot.userShares)} долей.`;
    }
    return basePart;
  }, [snapshot, vault]);

  const stateSummaryText = useMemo(() => {
    if (!vault) return 'Синхронизация состояния хранилища…';
    if (posActive) return `Позиция открыта: ${vault.position.toBase58()}`;
    if (vault.quote !== 0n) return 'Сначала обменяйте B обратно в A.';
    return 'Позиция закрыта, вклад и вывод доступны.';
  }, [vault, posActive]);

  const strategyStatusMeta = useMemo(() => {
    if (!vault) return { dot: 'neutral', badge: 'neutral', text: 'Загрузка' };
    if (posActive) return { dot: 'accent', badge: 'blue', text: 'Позиция открыта' };
    if (vault.quote !== 0n) return { dot: 'warning', badge: 'orange', text: 'Нужен обмен B → A' };
    return { dot: 'success', badge: 'green', text: 'Вклад и вывод открыты' };
  }, [vault, posActive]);

  const isDeposit = userMode === 'deposit';
  const receiveRaw = isDeposit ? amountPreview.depositShares : amountPreview.withdrawA;
  const userMaxRaw = snapshot?.user
    ? isDeposit
      ? snapshot.userBalanceA
      : snapshot.userShares
    : null;

  const startUserAction = (mode) => {
    setUserMode(mode);
    amountRef.current?.focus();
  };

  const widthValidation = useMemo(() => {
    const w = Number(widthInput);
    if (!Number.isSafeInteger(w) || w < TICK_SPACING || w > 10000 || w % TICK_SPACING !== 0) {
      return {
        type: 'error',
        message: `Целое число от ${TICK_SPACING} до 10000, кратное ${TICK_SPACING}`,
      };
    }
    return undefined;
  }, [widthInput]);

  return (
    <Theme theme={neutralTheme} mode={themeMode}>
      <AppShell
        height="auto"
        variant="elevated"
        topNav={
          <TopNav
            label="Навигация Liquidity Vault"
            heading={
              <div className="brand-mark">
                <VaultEmblem />
                <div className="brand-title-group">
                  <span className="brand-name">Liquidity Vault</span>
                  <span className="brand-sub">Raydium CLMM · Anchor CPI</span>
                </div>
              </div>
            }
            endContent={
              <div className="nav-controls">
                <Tooltip
                  placement="below"
                  delay={150}
                  content={
                    wsLive
                      ? 'Сеть Solana Devnet подтверждена по genesis hash. Подписка onAccountChange автоматически обновляет балансы при изменении VaultState.'
                      : 'Сеть Solana Devnet подтверждена по genesis hash. Транзакции в Mainnet заблокированы.'
                  }
                >
                  <span className="network-pill">
                    <StatusDot
                      variant={networkVerified ? 'success' : 'neutral'}
                      label={networkVerified ? 'Сеть Solana Devnet подтверждена' : 'Проверка сети Devnet'}
                      isPulsing={networkVerified}
                    />
                    <span>{wsLive ? 'Solana Devnet · Live' : 'Solana Devnet'}</span>
                  </span>
                </Tooltip>

                <Button
                  id="refresh"
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  label="Обновить данные"
                  tooltip="Обновить из Devnet"
                  isDisabled={busy}
                  isLoading={activeAction === 'refresh'}
                  icon={<RefreshCw size={15} />}
                  onClick={handleRefresh}
                />

                <Button
                  id="guide-open"
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  label="Справочник по протоколу"
                  tooltip="Справочник и описание кнопок"
                  icon={<CircleHelp size={16} />}
                  onClick={() => guideDialogRef.current?.showModal()}
                />

                <Button
                  variant="ghost"
                  size="sm"
                  isIconOnly
                  label={themeMode === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
                  tooltip={themeMode === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
                  icon={themeMode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                  onClick={() => setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'))}
                />

                <Button
                  id="connect"
                  variant={snapshot?.user ? 'secondary' : 'primary'}
                  size="sm"
                  label={
                    snapshot?.user
                      ? shortAddress(snapshot.user, 4, 4)
                      : 'Подключить кошелёк'
                  }
                  tooltip={
                    snapshot?.user
                      ? 'Подключённый кошелёк Solana Devnet (ключи остаются внутри расширения)'
                      : 'Подключить Phantom или Solflare в режиме Solana Devnet'
                  }
                  isDisabled={busy}
                  isLoading={activeAction === 'connect'}
                  icon={<Wallet size={15} />}
                  endContent={
                    isAdmin ? <Badge variant="teal" label="Admin" /> : undefined
                  }
                  onClick={handleConnect}
                />
              </div>
            }
          />
        }
      >
        <div className="vault-page">
          <output id="balances" className="visually-hidden">{balancesSummaryText}</output>

          <div className="workspace-grid">
            {/* Wallet panel: balance, quick actions, token list */}
            <section className="wallet-panel" aria-label="Сводка хранилища">
              <div className="wallet-account">
                <span className="wallet-avatar" aria-hidden="true">
                  <Wallet size={16} />
                </span>
                <span id="wallet" className="wallet-account-name">
                  {snapshot?.user ? (
                    <span className="mono">{shortAddress(snapshot.user, 6, 6)}</span>
                  ) : (
                    'Кошелёк не подключён'
                  )}
                </span>
                {snapshot?.user ? (
                  <CopyButton
                    value={snapshot.user}
                    ariaLabel="Скопировать адрес подключённого кошелька"
                  />
                ) : null}
              </div>

              <div className="balance-hero">
                <h1 className="balance-label">Хранилище ликвидности</h1>
                <div className="balance-value">
                  {snapshot ? formatDisplayAmount(snapshot.vaultBalanceA) : '—'}
                  <span className="balance-unit">A</span>
                </div>
                <p id="state" className={`state-pill state-pill--${strategyStatusMeta.dot}`}>
                  <StatusDot variant={strategyStatusMeta.dot} label={strategyStatusMeta.text} />
                  <span>{stateSummaryText}</span>
                </p>
              </div>

              <div className="action-tiles">
                <button type="button" className="action-tile" onClick={() => startUserAction('deposit')}>
                  <ArrowDownToLine size={22} aria-hidden="true" />
                  Внести
                </button>
                <button type="button" className="action-tile" onClick={() => startUserAction('withdraw')}>
                  <ArrowUpFromLine size={22} aria-hidden="true" />
                  Вывести
                </button>
                {isAdmin ? (
                  <button
                    type="button"
                    className="action-tile"
                    onClick={() => adminRef.current?.scrollIntoView({ block: 'start' })}
                  >
                    <ArrowLeftRight size={22} aria-hidden="true" />
                    Обмен
                  </button>
                ) : (
                  <a
                    className="action-tile"
                    href={explorerAddressUrl(ADDRESSES.program)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={22} aria-hidden="true" />
                    Explorer
                  </a>
                )}
                <button
                  type="button"
                  className="action-tile"
                  onClick={() => guideDialogRef.current?.showModal()}
                >
                  <CircleHelp size={22} aria-hidden="true" />
                  Справка
                </button>
              </div>

              {snapshot?.user ? (
                <div className="token-group">
                  <h2 className="token-group-title">Ваш кошелёк</h2>
                  <ul className="token-list">
                    <TokenRow
                      tone="a"
                      glyph="A"
                      name="Token A"
                      sub="Доступно"
                      value={formatDisplayAmount(snapshot.userBalanceA)}
                    />
                    <TokenRow
                      tone="share"
                      glyph={<Layers size={18} />}
                      name="Доли"
                      sub={
                        snapshot.userCard
                          ? `Внесено ${formatDisplayAmount(snapshot.userCard.deposited)} A`
                          : 'UserCard создастся при вкладе'
                      }
                      value={formatDisplayAmount(snapshot.userShares)}
                    />
                  </ul>
                </div>
              ) : null}

              <div className="token-group">
                <h2 className="token-group-title">В хранилище</h2>
                <ul className="token-list">
                  <TokenRow
                    tone="share"
                    glyph={<Layers size={18} />}
                    name="Доли"
                    sub="Выпущено всего"
                    value={vault ? formatDisplayAmount(vault.shares) : '—'}
                    valueSub={sharePriceRaw != null ? `1 = ${formatDisplayAmount(sharePriceRaw)} A` : null}
                  />
                  <TokenRow
                    tone="b"
                    glyph="B"
                    name="Token B"
                    sub="Остаток"
                    value={snapshot ? formatDisplayAmount(snapshot.vaultBalanceB) : '—'}
                  />
                  <TokenRow
                    tone="pool"
                    glyph={<ArrowLeftRight size={18} />}
                    name="Пул Raydium"
                    sub={
                      snapshot?.poolInfo
                        ? `Тик ${snapshot.poolInfo.tickCurrent}, ${(TRADE_FEE_RATE / 10000).toFixed(2)}%`
                        : 'Чтение пула…'
                    }
                    value={snapshot?.poolInfo ? snapshot.poolInfo.price : '—'}
                    valueSub="B за 1 A"
                  />
                </ul>
              </div>
            </section>

            <div className="workspace-col workspace-main">
              <section className="trade-card" aria-label="Вклад и вывод">
                <div className="segmented" role="group" aria-label="Тип операции">
                  <button
                    type="button"
                    data-mode="deposit"
                    aria-pressed={isDeposit}
                    disabled={busy}
                    onClick={() => setUserMode('deposit')}
                  >
                    Внести
                  </button>
                  <button
                    type="button"
                    data-mode="withdraw"
                    aria-pressed={!isDeposit}
                    disabled={busy}
                    onClick={() => setUserMode('withdraw')}
                  >
                    Вывести
                  </button>
                </div>

                {strategyBlocksUsers ? (
                  <Banner
                    status="warning"
                    title="Ввод и вывод временно заблокированы контрактом"
                    description={
                      posActive
                        ? 'У хранилища есть активная позиция в Raydium CLMM. Сначала администратор должен закрыть позицию и обменять остаток B обратно в A.'
                        : 'В хранилище остался баланс токена B. Сначала администратор должен обменять весь B обратно в A.'
                    }
                  />
                ) : null}

                <div className="trade-stack">
                  <div className={`trade-box${amountPreview.error ? ' trade-box--error' : ''}`}>
                    <div className="trade-box-head">
                      <label htmlFor="amount">{isDeposit ? 'Вы вносите' : 'Вы сжигаете'}</label>
                      {userMaxRaw != null ? (
                        <span>Доступно {formatDisplayAmount(userMaxRaw)}</span>
                      ) : null}
                    </div>
                    <div className="trade-box-main">
                      <input
                        id="amount"
                        ref={amountRef}
                        className="trade-input"
                        value={amountInput}
                        onChange={(e) => setAmountInput(e.target.value)}
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0"
                        aria-invalid={amountPreview.error ? true : undefined}
                        aria-describedby="amount-hint"
                      />
                      <span className="token-chip">
                        <span className={`token-icon token-icon--${isDeposit ? 'a' : 'share'}`} aria-hidden="true">
                          {isDeposit ? 'A' : <Layers size={14} />}
                        </span>
                        {isDeposit ? 'Token A' : 'Доли'}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="trade-flip"
                    aria-label={isDeposit ? 'Переключить на вывод' : 'Переключить на вклад'}
                    disabled={busy}
                    onClick={() => setUserMode(isDeposit ? 'withdraw' : 'deposit')}
                  >
                    <ArrowDown size={18} aria-hidden="true" />
                  </button>

                  <div className="trade-box">
                    <div className="trade-box-head">
                      <span>Вы получите</span>
                      <span>По текущему курсу</span>
                    </div>
                    <div className="trade-box-main">
                      <output className="trade-output" htmlFor="amount">
                        {amountPreview.valid && receiveRaw != null
                          ? formatDisplayAmount(receiveRaw)
                          : '—'}
                      </output>
                      <span className="token-chip">
                        <span className={`token-icon token-icon--${isDeposit ? 'share' : 'a'}`} aria-hidden="true">
                          {isDeposit ? <Layers size={14} /> : 'A'}
                        </span>
                        {isDeposit ? 'Доли' : 'Token A'}
                      </span>
                    </div>
                  </div>
                </div>

                <p id="amount-hint" className={`trade-hint${amountPreview.error ? ' trade-hint--error' : ''}`}>
                  {amountPreview.error || 'Положительное число, до 6 знаков после точки'}
                </p>

                <div className="preset-row preset-row--fill" role="group" aria-label="Быстрый выбор суммы">
                  {['0.5', '1', '5', '10'].map((val) => (
                    <button
                      key={val}
                      type="button"
                      className="preset-chip"
                      disabled={busy}
                      onClick={() => setAmountInput(val)}
                    >
                      {val}
                    </button>
                  ))}
                  {userMaxRaw != null && userMaxRaw > 0n ? (
                    <button
                      type="button"
                      className="preset-chip preset-chip--accent"
                      disabled={busy}
                      onClick={() => setAmountInput(formatAmount(userMaxRaw))}
                    >
                      Макс.
                    </button>
                  ) : null}
                </div>

                {isDeposit ? (
                  <Button
                    key="deposit"
                    data-action="deposit"
                    variant="primary"
                    size="lg"
                    width="100%"
                    label="Внести"
                    tooltip="Переводит токен A с вашего кошелька в PDA хранилища и выпускает вам share-токены (доли) по текущему курсу."
                    isDisabled={busy}
                    isLoading={activeAction === 'deposit'}
                    onClick={() => handleProtocolAction('deposit')}
                  />
                ) : (
                  <Button
                    key="withdraw"
                    data-action="withdraw"
                    variant="primary"
                    size="lg"
                    width="100%"
                    label="Вывести доли"
                    tooltip="Сжигает ваши share-токены (подписываете вы) и возвращает пропорциональную сумму токена A из PDA хранилища через CPI."
                    isDisabled={busy}
                    isLoading={activeAction === 'withdraw'}
                    onClick={() => handleProtocolAction('withdraw')}
                  />
                )}
              </section>

              {/* Non-admin informational banner */}
              {!isAdmin ? (
                <Banner
                  status="info"
                  title="Стратегия Raydium CLMM защищена проверкой администратора"
                  description={
                    vault
                      ? `Инструкции swap, open_position, collect_fees и close_position доступны только адресу администратора из VaultState (${shortAddress(vault.admin.toBase58(), 6, 4)}). Администратор не может вывести средства вкладчиков на свой кошелёк.`
                      : 'Панель управления Raydium CLMM появится автоматически после подключения кошелька администратора.'
                  }
                />
              ) : null}

              {/* Admin Raydium Strategy Panel (#admin kept hidden when !isAdmin for test_live.py + security clarity) */}
              <section id="admin" ref={adminRef} hidden={!isAdmin} aria-label="Панель администратора Raydium">
                <Card padding={5} elevation="none">
                  <VStack gap={4}>
                    <div className="card-header-stack">
                      <div className="card-header-row">
                        <Heading level={2}>Управление Raydium CLMM</Heading>
                        <Badge variant="teal" label="Администратор" />
                      </div>
                      <Text type="supporting" color="secondary">
                        CPI-операции от имени VaultState PDA в фиксированном пуле {shortAddress(ADDRESSES.poolId, 5, 4)}.
                      </Text>
                    </div>

                    {snapshot?.positionInfo ? (
                      <div className="active-pos-box">
                        <div className="card-header-row">
                          <Text type="label" size="sm">
                            Открытая позиция Raydium CLMM
                          </Text>
                          <AddressValue
                            address={snapshot.positionInfo.address}
                            label="Позиция CLMM"
                          />
                        </div>
                        <div className="active-pos-grid">
                          <div className="holding-item">
                            <span className="holding-label">Диапазон тиков</span>
                            <span className="holding-val mono">
                              [{snapshot.positionInfo.tickLower}, {snapshot.positionInfo.tickUpper}]
                            </span>
                          </div>
                          <div className="holding-item">
                            <span className="holding-label">Ликвидность (raw)</span>
                            <span className="holding-val mono">{snapshot.positionInfo.liquidity}</span>
                          </div>
                          <div className="holding-item">
                            <span className="holding-label">NFT позиции (T-2022)</span>
                            <span className="holding-val mono">
                              {shortAddress(snapshot.positionInfo.nftMint, 5, 4)}
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : null}

                    {/* Zone A: Swap CPI */}
                    <VStack gap={3}>
                      <Heading level={3}>Обмен в пуле (Swap CPI)</Heading>

                      <div className="swap-grid">
                        <Field
                          label="Направление"
                          labelTooltip="A → B переводит часть токена A в токен B перед открытием позиции. B → A возвращает весь остаток B обратно в A после закрытия позиции."
                          inputID="direction"
                          width="100%"
                        >
                          <div className="select-control-wrap">
                            <select
                              id="direction"
                              className="vault-select"
                              value={direction}
                              disabled={busy}
                              onChange={(e) => setDirection(e.target.value)}
                            >
                              <option value="ab">A → B</option>
                              <option value="ba">B → A</option>
                            </select>
                            <Button
                              variant="ghost"
                              size="sm"
                              isIconOnly
                              label="Поменять направление обмена"
                              tooltip="Переключить A → B / B → A"
                              isDisabled={busy}
                              icon={<ArrowLeftRight size={15} />}
                              onClick={() => setDirection((d) => (d === 'ab' ? 'ba' : 'ab'))}
                            />
                          </div>
                        </Field>

                        <TextInput
                          id="swapAmount"
                          label={`Количество (${direction === 'ab' ? 'Token A' : 'Token B'})`}
                          labelTooltip="Сколько токенов из счёта хранилища отправить на обмен в пул Raydium CLMM. Контракт автоматически ставит защиту от проскальзывания 1%."
                          value={swapAmount}
                          onChange={(val) => setSwapAmount(val)}
                          inputMode="decimal"
                          autoComplete="off"
                          width="100%"
                        />
                      </div>

                      <div className="action-row" style={{ justifyContent: 'space-between' }}>
                        <div className="preset-row" role="group" aria-label="Быстрые суммы для обмена">
                          {['1', '5', '10'].map((val) => (
                            <button
                              key={val}
                              type="button"
                              className="preset-chip"
                              disabled={busy}
                              onClick={() => setSwapAmount(val)}
                            >
                              {val} {direction === 'ab' ? 'A' : 'B'}
                            </button>
                          ))}
                          {snapshot && snapshot.vaultBalanceB > 0n ? (
                            <button
                              type="button"
                              className="preset-chip preset-chip--accent"
                              disabled={busy}
                              title="Подставить весь остаток B и выбрать направление B → A"
                              onClick={() => {
                                setDirection('ba');
                                setSwapAmount(formatAmount(snapshot.vaultBalanceB));
                              }}
                            >
                              Весь остаток B ({formatAmount(snapshot.vaultBalanceB)})
                            </button>
                          ) : null}
                        </div>

                        <Button
                          data-action="swap"
                          variant="primary"
                          size="md"
                          label="Обменять"
                          tooltip="Выполняет обмен токенов хранилища в пуле Raydium через CPI от имени VaultState PDA с допуском проскальзывания 1%."
                          isDisabled={busy}
                          isLoading={activeAction === 'swap'}
                          icon={<ArrowLeftRight size={15} />}
                          onClick={() => handleProtocolAction('swap')}
                        />
                      </div>

                      <Text type="supporting" color="secondary">
                        Минимальный выход вычисляется через Raydium SDK с защитой от проскальзывания 1%.
                      </Text>
                    </VStack>

                    <Divider />

                    {/* Zone B: Concentrated Liquidity Position */}
                    <VStack gap={3}>
                      <div className="card-header-row">
                        <Heading level={3}>Концентрированная позиция (CLMM)</Heading>
                        <div className="preset-row" role="group" aria-label="Шаблоны ширины диапазона">
                          {[
                            { label: '±300', val: '300' },
                            { label: '±600', val: '600' },
                            { label: '±1200', val: '1200' },
                          ].map((preset) => (
                            <button
                              key={preset.val}
                              type="button"
                              className="preset-chip"
                              disabled={busy}
                              onClick={() => setWidthInput(preset.val)}
                            >
                              {preset.label}
                            </button>
                          ))}
                          <button
                            type="button"
                            className="preset-chip"
                            disabled={busy}
                            onClick={() => setLiquidityInput('50000000')}
                          >
                            Ликв. 50M
                          </button>
                        </div>
                      </div>

                      <TickRangeVisualizer
                        tickCurrent={snapshot?.poolInfo?.tickCurrent ?? null}
                        widthText={widthInput}
                        activePosition={snapshot?.positionInfo ?? null}
                      />

                      <div className="clmm-params-grid">
                        <TextInput
                          id="width"
                          label="Полуширина (тиков)"
                          labelTooltip="Сколько тиков отступить влево и вправо от текущей цены пула. Должно быть кратно шагу пула (60). ±600 — диапазон примерно ±6%."
                          description={`Шаг пула: ${TICK_SPACING}`}
                          value={widthInput}
                          onChange={(val) => setWidthInput(val)}
                          inputMode="numeric"
                          autoComplete="off"
                          width="100%"
                          status={widthValidation}
                        />
                        <TextInput
                          id="liquidity"
                          label="Ликвидность (raw)"
                          labelTooltip="Внутренний размер позиции (целое u128) в формуле Raydium CLMM. Чем выше значение, тем больше токенов A и B уйдёт в позицию (для демо удобно 50000000)."
                          description="Положительное целое u128"
                          value={liquidityInput}
                          onChange={(val) => setLiquidityInput(val)}
                          inputMode="numeric"
                          autoComplete="off"
                          width="100%"
                        />
                        <TextInput
                          id="cap"
                          label="Макс. на токен"
                          labelTooltip="Предохранитель: максимальный расход каждого токена (A и B), который контракт разрешит при открытии позиции."
                          description="Лимит A и B при открытии"
                          value={capInput}
                          onChange={(val) => setCapInput(val)}
                          inputMode="decimal"
                          autoComplete="off"
                          width="100%"
                        />
                      </div>

                      <div className="action-row--triple">
                        <Button
                          data-action="open"
                          variant="primary"
                          size="md"
                          width="100%"
                          label="Открыть позицию"
                          tooltip="Создаёт позицию Raydium CLMM в выбранном диапазоне тиков и переводит туда A и B. NFT позиции (Token-2022) принадлежит VaultState PDA."
                          isDisabled={busy}
                          isLoading={activeAction === 'open'}
                          icon={<Layers size={15} />}
                          onClick={() => handleProtocolAction('open')}
                        />
                        <Button
                          data-action="fees"
                          variant="secondary"
                          size="md"
                          width="100%"
                          label="Собрать комиссии"
                          tooltip="Забирает накопленные торговые комиссии (0,25%) из открытой позиции на счета Vault без её закрытия (liquidity = 0)."
                          isDisabled={busy}
                          isLoading={activeAction === 'fees'}
                          icon={<Coins size={15} />}
                          onClick={() => handleProtocolAction('fees')}
                        />
                        <Button
                          data-action="close"
                          variant="destructive"
                          size="md"
                          width="100%"
                          label="Закрыть позицию"
                          tooltip="Одной транзакцией выводит всю ликвидность (допуск 1%) и закрывает NFT-позицию. После этого обменяйте остаток B обратно в A."
                          isDisabled={busy}
                          isLoading={activeAction === 'close'}
                          icon={<XCircle size={15} />}
                          onClick={() => handleProtocolAction('close')}
                        />
                      </div>

                      <Text type="supporting" color="secondary">
                        Закрытие объединяет remove_liquidity и close_position в одной транзакции. Лимит цены закрытия рассчитан с допуском 1%.
                      </Text>
                    </VStack>
                  </VStack>
                </Card>
              </section>
            </div>

            {/* Secondary Right Rail: Live Transaction Status + On-Chain Accounts & Architecture */}
            <aside className="workspace-col workspace-rail" aria-label="Транзакции и ончейн-аккаунты">
              {/* Transaction Status & Session Log */}
              <Card padding={5} elevation="none">
                <VStack gap={3}>
                  <div className="card-header-row">
                    <Heading level={2}>Активность</Heading>
                    {txHistory.length > 0 ? (
                      <Badge variant="neutral" label={`Сессия: ${txHistory.length}`} />
                    ) : null}
                  </div>

                  {busy ? (
                    <progress className="tx-progress" aria-label="Выполнение запроса Solana Devnet" />
                  ) : null}

                  <div className={`status-box status-box--${statusState.tone}`}>
                    <div className="status-box-label">
                      <StatusDot
                        variant={
                          statusState.tone === 'success'
                            ? 'success'
                            : statusState.tone === 'error'
                              ? 'error'
                              : statusState.tone === 'pending'
                                ? 'accent'
                                : 'neutral'
                        }
                        label="Статус транзакции"
                        isPulsing={statusState.tone === 'pending'}
                      />
                      <span>
                        {statusState.tone === 'success'
                          ? 'Подтверждено в Devnet'
                          : statusState.tone === 'error'
                            ? 'Ошибка операции'
                            : statusState.tone === 'pending'
                              ? 'Выполняется'
                              : 'Статус операций'}
                      </span>
                    </div>
                    <output id="status" className="status-output" aria-live="polite">
                      <span>{statusState.text}</span>
                      {statusState.signature ? (
                        <a
                          className="status-explorer-link"
                          href={explorerTxUrl(statusState.signature)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Открыть в Explorer
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                      ) : null}
                    </output>
                  </div>

                  <TabList
                    role="tablist"
                    value={txTab}
                    onChange={setTxTab}
                    size="sm"
                    layout="fill"
                  >
                    <Tab
                      value="session"
                      label={txHistory.length > 0 ? `Сессия (${txHistory.length})` : 'Сессия'}
                      panelId="panel-tx-session"
                    />
                    <Tab
                      value="card"
                      label={cardHistory.length > 0 ? `UserCard (${cardHistory.length})` : 'UserCard'}
                      panelId="panel-tx-card"
                    />
                    <Tab
                      value="evidence"
                      label={`Эталон (${EVIDENCE_TXS.length})`}
                      panelId="panel-tx-evidence"
                    />
                  </TabList>

                  {txTab === 'session' ? (
                    <div id="panel-tx-session" role="tabpanel">
                      {txHistory.length > 0 ? (
                        <ul className="tx-history-list">
                          {txHistory.map((item) => (
                            <li key={item.id} className="tx-history-item">
                              <div className="tx-history-meta">
                                <Text type="label" size="sm">
                                  {item.action}
                                </Text>
                                <Text type="supporting" color="secondary" hasTabularNumbers>
                                  {item.time} · {shortAddress(item.sig, 6, 6)}
                                </Text>
                              </div>
                              <div className="tx-history-actions">
                                <Badge
                                  variant={item.ok ? 'green' : 'red'}
                                  label={item.ok ? 'OK' : 'Err'}
                                />
                                <CopyButton
                                  value={item.sig}
                                  ariaLabel={`Скопировать подпись транзакции: ${item.action}`}
                                />
                                <a
                                  className="icon-link-btn"
                                  href={explorerTxUrl(item.sig)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Открыть транзакцию в Explorer: ${item.action}`}
                                >
                                  <ExternalLink size={14} aria-hidden="true" />
                                </a>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <Text type="supporting" color="secondary">
                          Подписанные в этой сессии транзакции появятся здесь со ссылками на Solana Explorer.
                        </Text>
                      )}
                    </div>
                  ) : null}

                  {txTab === 'card' ? (
                    <div id="panel-tx-card" role="tabpanel">
                      {!snapshot?.user ? (
                        <Text type="supporting" color="secondary">
                          Подключите кошелёк, чтобы загрузить ончейн-историю вашей карточки UserCard из Solana Devnet.
                        </Text>
                      ) : cardHistoryLoading && cardHistory.length === 0 ? (
                        <Text type="supporting" color="secondary">
                          Загрузка подписей UserCard (getSignaturesForAddress)…
                        </Text>
                      ) : cardHistory.length > 0 ? (
                        <ul className="tx-history-list">
                          {cardHistory.map((item) => {
                            const formattedTime = item.blockTime
                              ? new Date(item.blockTime).toLocaleString('ru-RU', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : `Слот ${item.slot}`;
                            return (
                              <li key={item.sig} className="tx-history-item">
                                <div className="tx-history-meta">
                                  <Text type="label" size="sm" hasTabularNumbers>
                                    {shortAddress(item.sig, 7, 6)}
                                  </Text>
                                  <Text type="supporting" color="secondary" hasTabularNumbers>
                                    {formattedTime} · slot {item.slot}
                                  </Text>
                                </div>
                                <div className="tx-history-actions">
                                  <Badge
                                    variant={item.ok ? 'green' : 'red'}
                                    label={item.ok ? 'OK' : 'Err'}
                                  />
                                  <CopyButton
                                    value={item.sig}
                                    ariaLabel={`Скопировать подпись UserCard: ${shortAddress(item.sig, 5, 4)}`}
                                  />
                                  <a
                                    className="icon-link-btn"
                                    href={explorerTxUrl(item.sig)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`Открыть транзакцию UserCard в Explorer`}
                                  >
                                    <ExternalLink size={14} aria-hidden="true" />
                                  </a>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <Text type="supporting" color="secondary">
                          Для этого кошелька пока нет ончейн-транзакций по UserCard.
                        </Text>
                      )}
                    </div>
                  ) : null}

                  {txTab === 'evidence' ? (
                    <div id="panel-tx-evidence" role="tabpanel">
                      <ul className="evidence-list">
                        {EVIDENCE_TXS.map((tx) => (
                          <li key={tx.id} className="evidence-row">
                            <Text type="supporting" color="primary">
                              {tx.label}
                            </Text>
                            <a
                              className="evidence-link"
                              href={explorerTxUrl(tx.sig)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              {shortAddress(tx.sig, 5, 4)}
                              <ExternalLink size={12} aria-hidden="true" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </VStack>
              </Card>

              {/* Accounts & PDA Architecture Explorer */}
              <Card padding={5} elevation="none">
                <VStack gap={3}>
                  <Heading level={2}>Ончейн-структура</Heading>

                  <TabList
                    role="tablist"
                    value={architectureTab}
                    onChange={setArchitectureTab}
                    size="sm"
                    layout="fill"
                  >
                    <Tab value="accounts" label="Аккаунты Devnet" panelId="panel-accounts" />
                    <Tab value="pda" label="Схема PDA" panelId="panel-pda" />
                  </TabList>

                  {architectureTab === 'accounts' ? (
                    <div id="panel-accounts" role="tabpanel">
                    <MetadataList orientation="vertical" columns="single">
                      <MetadataListItem label="Программа">
                        <AddressValue address={ADDRESSES.program} label="Программа simple_vault" />
                      </MetadataListItem>
                      <MetadataListItem label="VaultState PDA">
                        <AddressValue address={ADDRESSES.vaultState} label="VaultState PDA" />
                      </MetadataListItem>
                      <MetadataListItem label="Хранилище A">
                        <AddressValue address={ADDRESSES.vaultTokenA} label="Хранилище токена A" />
                      </MetadataListItem>
                      <MetadataListItem label="Счёт Quote B">
                        <AddressValue address={ADDRESSES.vaultQuoteB} label="Quote ATA токена B" />
                      </MetadataListItem>
                      <MetadataListItem label="Share Mint">
                        <AddressValue address={ADDRESSES.shareMint} label="Share Mint PDA" />
                      </MetadataListItem>
                      <MetadataListItem label="Пул Raydium">
                        <AddressValue address={ADDRESSES.poolId} label="Пул Raydium CLMM" />
                      </MetadataListItem>
                      {vault ? (
                        <MetadataListItem label="Администратор">
                          <AddressValue address={vault.admin.toBase58()} label="Администратор Vault" />
                        </MetadataListItem>
                      ) : null}
                      {snapshot?.userCardPda ? (
                        <MetadataListItem label="Ваш UserCard">
                          <AddressValue address={snapshot.userCardPda} label="UserCard PDA" />
                        </MetadataListItem>
                      ) : null}
                    </MetadataList>
                    </div>
                  ) : (
                    <div id="panel-pda" role="tabpanel" className="pda-tree">
                      <div className="pda-node pda-node--root">
                        <div className="pda-node-head">
                          <span className="pda-node-title">VaultState PDA</span>
                          <span className="pda-seed">[&quot;vault&quot;, mint_a]</span>
                        </div>
                        <span className="pda-node-desc">
                          Владелец — программа Anchor. Хранит admin, total_tokens, total_shares, текущую позицию и quote_balance. Не имеет приватного ключа.
                        </span>
                      </div>

                      <div className="pda-children">
                        <div className="pda-node">
                          <div className="pda-node-head">
                            <span className="pda-node-title">vault_token_account</span>
                            <span className="pda-seed">[&quot;vault_tokens&quot;, mint_a]</span>
                          </div>
                          <span className="pda-node-desc">
                            Хранит все депозиты Token A. Переводы подписывает только VaultState PDA.
                          </span>
                        </div>

                        <div className="pda-node">
                          <div className="pda-node-head">
                            <span className="pda-node-title">quote ATA (Token B)</span>
                            <span className="pda-seed">ATA(VaultState, mint_b)</span>
                          </div>
                          <span className="pda-node-desc">
                            Временный счёт для котируемого токена B при работе со стратегией Raydium.
                          </span>
                        </div>

                        <div className="pda-node">
                          <div className="pda-node-head">
                            <span className="pda-node-title">share_mint</span>
                            <span className="pda-seed">[&quot;share_mint&quot;, mint_a]</span>
                          </div>
                          <span className="pda-node-desc">
                            SPL Mint долей вкладчиков (mint authority = VaultState).
                          </span>
                        </div>

                        <div className="pda-node">
                          <div className="pda-node-head">
                            <span className="pda-node-title">UserCard PDA</span>
                            <span className="pda-seed">[&quot;user_card&quot;, vault, user]</span>
                          </div>
                          <span className="pda-node-desc">
                            Персональный учёт депозитов и долей каждого пользователя.
                          </span>
                        </div>

                        <div className="pda-node">
                          <div className="pda-node-head">
                            <span className="pda-node-title">Raydium CLMM NFT</span>
                            <span className="pda-seed">Token-2022 · CPI</span>
                          </div>
                          <span className="pda-node-desc">
                            NFT активной позиции в пуле принадлежит VaultState PDA; комиссии и возврат ликвидности поступают обратно в хранилище.
                          </span>
                        </div>
                      </div>

                      <div className="invariants-strip">
                        <Badge variant="neutral" label="has_one = admin" />
                        <Badge variant="neutral" label="Genesis Devnet check" />
                        <Badge variant="neutral" label="Slippage 1%" />
                      </div>
                    </div>
                  )}
                </VStack>
              </Card>
            </aside>
          </div>

          <footer className="vault-footer">
            <span>Solana Devnet · Только тестовые токены · Подпись транзакций происходит в кошельке</span>
            <span className="mono">Program {shortAddress(ADDRESSES.program, 6, 4)}</span>
          </footer>
        </div>
        <GuideDialog
          dialogRef={guideDialogRef}
          sharePriceText={sharePriceRaw != null ? formatDisplayAmount(sharePriceRaw) : '1.000000'}
          vaultAText={snapshot ? formatDisplayAmount(snapshot.vaultBalanceA) : '—'}
          totalSharesText={vault ? formatDisplayAmount(vault.shares) : '—'}
          onClose={() => guideDialogRef.current?.close()}
        />
      </AppShell>
    </Theme>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(<App />);
}
