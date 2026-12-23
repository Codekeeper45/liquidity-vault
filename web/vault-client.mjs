import './polyfill.mjs';
import { Buffer } from 'buffer';
import {
  Connection,
  Keypair,
  PublicKey,
  ComputeBudgetProgram,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
} from '@solana/spl-token';
import {
  ClmmInstrument,
  Raydium,
  DEV_API_URLS,
  PoolUtils,
  PoolInfoLayout,
  PositionInfoLayout,
  TickUtils,
  SqrtPriceMath,
  LiquidityMath,
  getPdaPersonalPositionAddress,
  getPdaProtocolPositionAddress,
  getPdaTickArrayAddress,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import pool from '../evidence/devnet-pool.json';
import deployment from '../evidence/devnet-weeks12-13.json';

export const DEVNET_GENESIS = 'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG';
export const RPC_ENDPOINT = 'https://api.devnet.solana.com';
export const DECIMALS = 6;
export const SCALE = 1_000_000n;

export const conn = new Connection(RPC_ENDPOINT, 'confirmed');

const pk = (x) => new PublicKey(x);

export const PROGRAM_ID = pk(deployment.program);
export const VAULT_STATE = pk(deployment.vault);
export const POOL_ID = pk(pool.poolId);
export const CLMM_PROGRAM = pk(pool.clmmProgram);
export const TOKEN_A = pk(pool.tokenA);
export const TOKEN_B = pk(pool.tokenB);
export const AMM_CONFIG = pk(pool.ammConfig);
export const TICK_SPACING = pool.tickSpacing;
export const TRADE_FEE_RATE = pool.tradeFeeRate;

export function findVaultPda(seed, ...keys) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(seed), ...keys.map((x) => x.toBuffer())],
    PROGRAM_ID,
  )[0];
}

export const VAULT_BASE_ATA = findVaultPda('vault_tokens', TOKEN_A);
export const SHARE_MINT = findVaultPda('share_mint', TOKEN_A);
export const VAULT_QUOTE_ATA = getAssociatedTokenAddressSync(TOKEN_B, VAULT_STATE, true);

export const ADDRESSES = {
  program: PROGRAM_ID.toBase58(),
  vaultState: VAULT_STATE.toBase58(),
  vaultTokenA: VAULT_BASE_ATA.toBase58(),
  vaultQuoteB: VAULT_QUOTE_ATA.toBase58(),
  shareMint: SHARE_MINT.toBase58(),
  tokenA: TOKEN_A.toBase58(),
  tokenB: TOKEN_B.toBase58(),
  poolId: POOL_ID.toBase58(),
  clmmProgram: CLMM_PROGRAM.toBase58(),
};

export const EVIDENCE_TXS = [
  { id: 'initialize', label: 'Инициализация Vault', sig: deployment.initialize },
  { id: 'deposit', label: 'Депозит токена A', sig: deployment.deposit },
  { id: 'swap', label: 'Обмен A → B (Raydium CPI)', sig: deployment.swap?.tx },
  { id: 'position', label: 'Открытие CLMM-позиции', sig: deployment.position?.tx },
  { id: 'fees', label: 'Сбор комиссий (907 A / 259 B raw)', sig: deployment.fees?.tx },
  { id: 'closed', label: 'Закрытие позиции', sig: deployment.closed?.tx },
  { id: 'rebalance', label: 'Ребалансировка диапазона', sig: deployment.rebalanceNew?.tx },
].filter((item) => Boolean(item.sig));

const key = (pubkey, isWritable = false, isSigner = false) => ({ pubkey, isWritable, isSigner });
const u = (x, n) => new BN(String(x)).toArrayLike(Buffer, 'le', n);
const i32 = (x) => {
  const b = Buffer.alloc(4);
  b.writeInt32LE(x);
  return b;
};

export function parseTokenAmount(rawText, decimals = DECIMALS) {
  const s = String(rawText ?? '').trim();
  if (!/^\d+(\.\d{1,6})?$/.test(s)) {
    throw new Error('Введите положительное число, до 6 знаков после точки');
  }
  const [a, b = ''] = s.split('.');
  const n = BigInt(a) * 10n ** BigInt(decimals) + BigInt(b.padEnd(decimals, '0'));
  if (n <= 0n || n >= 2n ** 64n) {
    throw new Error('Сумма вне диапазона');
  }
  return n;
}

export function formatAmount(n) {
  const value = typeof n === 'bigint' ? n : BigInt(n ?? 0);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  return `${negative ? '-' : ''}${abs / SCALE}.${String(abs % SCALE).padStart(6, '0')}`;
}

export function shortAddress(addr, head = 4, tail = 4) {
  const s = String(addr ?? '');
  if (s.length <= head + tail + 3) return s;
  return `${s.slice(0, head)}…${s.slice(-tail)}`;
}

export function explorerAddressUrl(addr) {
  return `https://explorer.solana.com/address/${addr}?cluster=devnet`;
}

export function explorerTxUrl(sig) {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
}

export function tickToPrice(tick) {
  if (!Number.isFinite(tick)) return 0;
  return Math.pow(1.0001, tick);
}

export function computeSharePriceRaw(totalTokens, totalShares) {
  if (!totalShares || totalShares <= 0n) return SCALE;
  return (totalTokens * SCALE) / totalShares;
}

export function estimateDepositShares(amountInRaw, totalTokens, totalShares) {
  if (!amountInRaw || amountInRaw <= 0n) return 0n;
  if (!totalShares || totalShares === 0n || !totalTokens || totalTokens === 0n) {
    return amountInRaw;
  }
  return (amountInRaw * totalShares) / totalTokens;
}

export function estimateWithdrawTokens(sharesInRaw, totalTokens, totalShares) {
  if (!sharesInRaw || sharesInRaw <= 0n || !totalShares || totalShares === 0n) return 0n;
  return (sharesInRaw * totalTokens) / totalShares;
}

export function isPositionActive(vaultState) {
  return Boolean(vaultState?.position && !vaultState.position.equals(PublicKey.default));
}

export function getWalletAddress(wallet) {
  return wallet?.publicKey ? pk(wallet.publicKey.toString()) : null;
}

export function detectWalletProvider() {
  return window.phantom?.solana || window.solflare || (window.solana?.signTransaction ? window.solana : null);
}

let verifiedGenesisHash = null;

export async function assertDevnetNetwork(force = false) {
  if (!force && verifiedGenesisHash === DEVNET_GENESIS) {
    return verifiedGenesisHash;
  }
  const hash = await conn.getGenesisHash();
  if (hash !== DEVNET_GENESIS) {
    throw new Error('RPC не Solana Devnet');
  }
  verifiedGenesisHash = hash;
  return hash;
}

function readTokenAccountAmount(accountInfo) {
  return accountInfo && accountInfo.data.length >= 72
    ? Buffer.from(accountInfo.data).readBigUInt64LE(64)
    : 0n;
}

export function decodeVaultState(accountInfo) {
  if (!accountInfo?.owner.equals(PROGRAM_ID) || accountInfo.data.length < 193) {
    throw new Error('Хранилище не найдено');
  }
  const b = Buffer.from(accountInfo.data);
  return {
    admin: pk(b.subarray(8, 40)),
    tokenMint: pk(b.subarray(40, 72)),
    vaultTokenAccount: pk(b.subarray(72, 104)),
    shareMint: pk(b.subarray(104, 136)),
    totalTokens: b.readBigUInt64LE(136),
    shares: b.readBigUInt64LE(144),
    bump: b.readUInt8(152),
    position: pk(b.subarray(153, 185)),
    quote: b.readBigUInt64LE(185),
  };
}

export function decodeUserCard(accountInfo) {
  if (!accountInfo?.owner.equals(PROGRAM_ID) || accountInfo.data.length < 89) {
    return null;
  }
  const b = Buffer.from(accountInfo.data);
  return {
    vault: pk(b.subarray(8, 40)),
    owner: pk(b.subarray(40, 72)),
    deposited: b.readBigUInt64LE(72),
    shares: b.readBigUInt64LE(80),
    bump: b.readUInt8(88),
  };
}

export async function fetchVaultState() {
  const info = await conn.getAccountInfo(VAULT_STATE);
  return decodeVaultState(info);
}

export async function fetchUserCardHistory(userCardAddress, limit = 8) {
  if (!userCardAddress) return [];
  try {
    const sigs = await conn.getSignaturesForAddress(pk(userCardAddress), { limit }, 'confirmed');
    return sigs.map((item) => ({
      sig: item.signature,
      slot: item.slot,
      ok: item.err == null,
      blockTime: item.blockTime ? item.blockTime * 1000 : null,
      status: item.confirmationStatus || 'confirmed',
    }));
  } catch {
    return [];
  }
}

export function subscribeVaultChanges(onChange) {
  let subId = null;
  let timer = null;
  try {
    subId = conn.onAccountChange(
      VAULT_STATE,
      () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          onChange?.();
        }, 450);
      },
      'confirmed',
    );
  } catch {
    return { active: false, unsubscribe: () => {} };
  }
  return {
    active: subId != null,
    unsubscribe: () => {
      clearTimeout(timer);
      if (subId != null) {
        conn.removeAccountChangeListener(subId).catch(() => {});
      }
    },
  };
}

export async function fetchDashboardSnapshot(wallet) {
  const user = getWalletAddress(wallet);
  const userCardPda = user ? findVaultPda('user_card', VAULT_STATE, user) : null;
  const userAtaA = user ? getAssociatedTokenAddressSync(TOKEN_A, user) : null;
  const userAtaShare = user ? getAssociatedTokenAddressSync(SHARE_MINT, user) : null;

  const keys = [VAULT_STATE, VAULT_BASE_ATA, VAULT_QUOTE_ATA, POOL_ID];
  if (user) {
    keys.push(userAtaA, userAtaShare, userCardPda);
  }

  const infos = await conn.getMultipleAccountsInfo(keys);
  const vault = decodeVaultState(infos[0]);
  const vaultBalanceA = readTokenAccountAmount(infos[1]);
  const vaultBalanceB = readTokenAccountAmount(infos[2]);

  let poolInfo = null;
  if (infos[3]?.owner.equals(CLMM_PROGRAM)) {
    try {
      const decoded = PoolInfoLayout.decode(infos[3].data);
      const priceStr = SqrtPriceMath.sqrtPriceX64ToPrice(
        decoded.sqrtPriceX64,
        decoded.mintDecimalsA,
        decoded.mintDecimalsB,
      ).toFixed(6);
      poolInfo = {
        tickCurrent: decoded.tickCurrent,
        tickSpacing: decoded.tickSpacing,
        liquidity: decoded.liquidity.toString(),
        price: priceStr,
      };
    } catch {
      poolInfo = null;
    }
  }

  let positionInfo = null;
  if (isPositionActive(vault)) {
    try {
      const posAcc = await conn.getAccountInfo(vault.position);
      if (posAcc?.owner.equals(CLMM_PROGRAM)) {
        const decodedPos = PositionInfoLayout.decode(posAcc.data);
        positionInfo = {
          address: vault.position.toBase58(),
          nftMint: decodedPos.nftMint.toBase58(),
          tickLower: decodedPos.tickLower,
          tickUpper: decodedPos.tickUpper,
          liquidity: decodedPos.liquidity.toString(),
          inRange:
            poolInfo != null
              ? poolInfo.tickCurrent >= decodedPos.tickLower &&
                poolInfo.tickCurrent < decodedPos.tickUpper
              : null,
        };
      }
    } catch {
      positionInfo = null;
    }
  }

  const userBalanceA = user ? readTokenAccountAmount(infos[4]) : 0n;
  const userShares = user ? readTokenAccountAmount(infos[5]) : 0n;
  const userCard = user ? decodeUserCard(infos[6]) : null;

  return {
    vault,
    vaultBalanceA,
    vaultBalanceB,
    poolInfo,
    positionInfo,
    user: user ? user.toBase58() : null,
    userCardPda: userCardPda ? userCardPda.toBase58() : null,
    userBalanceA,
    userShares,
    userCard,
    isAdmin: Boolean(user && user.equals(vault.admin)),
    fetchedAt: Date.now(),
  };
}

async function anchorInstruction(name, keys, ...body) {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`global:${name}`),
  );
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys,
    data: Buffer.concat([Buffer.from(hash).subarray(0, 8), ...body]),
  });
}

function strategyInstruction(name, user, rx, ...body) {
  return anchorInstruction(
    name,
    [
      key(user, false, true),
      key(VAULT_STATE, true),
      key(VAULT_BASE_ATA, true),
      key(VAULT_QUOTE_ATA, true),
      key(CLMM_PROGRAM),
      ...rx.keys.map((k) => (k.pubkey.equals(VAULT_STATE) ? { ...k, isSigner: false } : k)),
    ],
    ...body,
  );
}

async function sendVersionedTx(wallet, ixs, signers, onSubmitted, onStage) {
  const payer = getWalletAddress(wallet);
  if (!payer) throw new Error('Сначала подключите кошелёк');

  onStage?.('Получение blockhash Solana Devnet…');
  const block = await conn.getLatestBlockhash();
  const tx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: payer,
      recentBlockhash: block.blockhash,
      instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 950000 }), ...ixs],
    }).compileToV0Message(),
  );

  // Sign with wallet first so extensions like Phantom/Solflare do not strip partial signatures.
  onStage?.('Подтвердите транзакцию в окне Phantom…');
  const signed = await wallet.signTransaction(tx);
  if (signers.length) {
    signed.sign(signers);
  }
  if (!getWalletAddress(wallet)?.equals(payer)) {
    throw new Error('Кошелёк сменился');
  }

  onStage?.('Отправка транзакции в Devnet…');
  const sig = await conn.sendRawTransaction(signed.serialize(), { maxRetries: 3 });
  onSubmitted?.(sig);

  const result = await conn.confirmTransaction({ ...block, signature: sig }, 'confirmed');
  if (result.value.err) {
    throw Object.assign(new Error('Сеть отклонила транзакцию'), { signature: sig });
  }
  return sig;
}

export async function executeUserAction({ wallet, action, amountText, vault, onSubmitted, onStage }) {
  const user = getWalletAddress(wallet);
  if (!user) throw new Error('Сначала подключите кошелёк');

  if (isPositionActive(vault) || vault.quote !== 0n) {
    throw new Error('Сначала администратор должен закрыть позицию и обменять B на A');
  }

  const n = parseTokenAmount(amountText);
  const card = findVaultPda('user_card', VAULT_STATE, user);
  const ua = getAssociatedTokenAddressSync(TOKEN_A, user);
  const us = getAssociatedTokenAddressSync(SHARE_MINT, user);
  const [ca, ta, sa] = await conn.getMultipleAccountsInfo([card, ua, us]);

  if (action === 'deposit' && readTokenAccountAmount(ta) < n) {
    throw new Error('Недостаточно токена A');
  }
  if (action === 'withdraw' && (!ca || readTokenAccountAmount(sa) < n)) {
    throw new Error('Недостаточно долей');
  }

  const ixs = [];
  if (!ca) {
    ixs.push(
      await anchorInstruction('create_user_card', [
        key(VAULT_STATE),
        key(card, true),
        key(user, true, true),
        key(SystemProgram.programId),
      ]),
    );
  }
  if (!sa) {
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(user, us, user, SHARE_MINT));
  }
  if (!ta) {
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(user, ua, user, TOKEN_A));
  }
  ixs.push(
    await anchorInstruction(
      action,
      [
        key(VAULT_STATE, true),
        key(card, true),
        key(VAULT_BASE_ATA, true),
        key(SHARE_MINT, true),
        key(ua, true),
        key(us, true),
        key(user, true, true),
        key(TOKEN_PROGRAM_ID),
      ],
      u(n, 8),
    ),
  );

  return sendVersionedTx(wallet, ixs, [], onSubmitted, onStage);
}

export async function executeAdminAction({
  wallet,
  action,
  vault,
  direction,
  swapAmountText,
  widthText,
  liquidityText,
  capText,
  onSubmitted,
  onStage,
}) {
  const user = getWalletAddress(wallet);
  if (!user) throw new Error('Сначала подключите кошелёк');
  if (!user.equals(vault.admin)) {
    throw new Error('Нужен кошелёк администратора');
  }

  const sdk = await Raydium.load({
    connection: conn,
    owner: user,
    cluster: 'devnet',
    urlConfigs: DEV_API_URLS,
    disableFeatureCheck: true,
    disableLoadToken: true,
  });
  const { computePoolInfo: p, tickData } = await sdk.clmm.getPoolInfoFromRpc(pool.poolId);

  if (action === 'swap') {
    const forward = direction === 'ab';
    const n = new BN(String(parseTokenAmount(swapAmountText)));
    const mint = forward ? TOKEN_A : TOKEN_B;
    const q = PoolUtils.computeAmountOut({
      poolInfo: p,
      tickArrayCache: tickData[pool.poolId],
      baseMint: mint,
      epochInfo: await conn.getEpochInfo(),
      amountIn: n,
      slippage: 0.01,
      catchLiquidityInsufficient: false,
    });
    const min = q.minAmountOut.amount;
    if (min.isZero()) {
      throw new Error('Сумма слишком мала для обмена');
    }
    const rx = ClmmInstrument.swapInstruction(
      CLMM_PROGRAM,
      VAULT_STATE,
      POOL_ID,
      AMM_CONFIG,
      forward ? VAULT_BASE_ATA : VAULT_QUOTE_ATA,
      forward ? VAULT_QUOTE_ATA : VAULT_BASE_ATA,
      forward ? p.vaultA : p.vaultB,
      forward ? p.vaultB : p.vaultA,
      mint,
      forward ? TOKEN_B : TOKEN_A,
      q.remainingAccounts,
      p.observationId,
      n,
      min,
      new BN(0),
      true,
    );
    return sendVersionedTx(
      wallet,
      [await strategyInstruction('swap', user, rx, u(n, 8), u(min, 8), Buffer.from([+forward]))],
      [],
      onSubmitted,
      onStage,
    );
  }

  const parts = (nft, lower, upper) => {
    const ls = TickUtils.getTickArrayStartIndexByTick(lower, TICK_SPACING);
    const us = TickUtils.getTickArrayStartIndexByTick(upper, TICK_SPACING);
    return {
      ls,
      us,
      lt: getPdaTickArrayAddress(CLMM_PROGRAM, POOL_ID, ls).publicKey,
      ut: getPdaTickArrayAddress(CLMM_PROGRAM, POOL_ID, us).publicKey,
      proto: getPdaProtocolPositionAddress(CLMM_PROGRAM, POOL_ID, lower, upper).publicKey,
      personal: getPdaPersonalPositionAddress(CLMM_PROGRAM, nft).publicKey,
      ata: getAssociatedTokenAddressSync(nft, VAULT_STATE, true, TOKEN_2022_PROGRAM_ID),
    };
  };

  if (action === 'open') {
    if (isPositionActive(vault)) {
      throw new Error('Уже есть открытая позиция');
    }
    const width = Number(widthText);
    const text = String(liquidityText ?? '').trim();
    if (
      !Number.isSafeInteger(width) ||
      width < TICK_SPACING ||
      width > 10000 ||
      width % TICK_SPACING !== 0 ||
      !/^\d{1,38}$/.test(text) ||
      BigInt(text) <= 0n
    ) {
      throw new Error('Проверьте ликвидность и диапазон');
    }
    const n = new BN(text);
    const limit = new BN(String(parseTokenAmount(capText)));
    const nft = Keypair.generate();
    const center = Math.floor(p.tickCurrent / TICK_SPACING) * TICK_SPACING;
    const lower = center - width;
    const upper = center + width;
    const { ls, us, lt, ut, proto, personal, ata } = parts(nft.publicKey, lower, upper);
    const rx = ClmmInstrument.openPositionFromLiquidityInstruction22(
      CLMM_PROGRAM,
      user,
      POOL_ID,
      VAULT_STATE,
      nft.publicKey,
      ata,
      proto,
      lt,
      ut,
      personal,
      VAULT_BASE_ATA,
      VAULT_QUOTE_ATA,
      p.vaultA,
      p.vaultB,
      TOKEN_A,
      TOKEN_B,
      lower,
      upper,
      ls,
      us,
      n,
      limit,
      limit,
      'no-create',
    );
    return sendVersionedTx(
      wallet,
      [
        await strategyInstruction(
          'open_position',
          user,
          rx,
          i32(lower),
          i32(upper),
          i32(ls),
          i32(us),
          u(n, 16),
          u(limit, 8),
          u(limit, 8),
        ),
      ],
      [nft],
      onSubmitted,
      onStage,
    );
  }

  if (!isPositionActive(vault)) {
    throw new Error('Нет открытой позиции');
  }
  const info = await conn.getAccountInfo(vault.position);
  if (!info?.owner.equals(CLMM_PROGRAM)) {
    throw new Error('Позиция в Raydium не найдена');
  }
  const { nftMint, tickLower, tickUpper, liquidity } = PositionInfoLayout.decode(info.data);
  const { lt, ut, proto, personal, ata } = parts(nftMint, tickLower, tickUpper);
  if (!personal.equals(vault.position)) {
    throw new Error('Некорректный адрес позиции');
  }

  const collect = action === 'fees';
  const liq = collect ? new BN(0) : liquidity;
  const mins = collect
    ? { amountSlippageA: new BN(0), amountSlippageB: new BN(0) }
    : LiquidityMath.getAmountsFromLiquidityWithSlippage(
        p.sqrtPriceX64,
        SqrtPriceMath.getSqrtPriceX64FromTick(tickLower),
        SqrtPriceMath.getSqrtPriceX64FromTick(tickUpper),
        liq,
        false,
        false,
        0.01,
      );
  const { amountSlippageA: ma, amountSlippageB: mb } = mins;
  const rx = ClmmInstrument.decreaseLiquidityInstruction(
    CLMM_PROGRAM,
    VAULT_STATE,
    ata,
    personal,
    POOL_ID,
    proto,
    lt,
    ut,
    VAULT_BASE_ATA,
    VAULT_QUOTE_ATA,
    p.vaultA,
    p.vaultB,
    TOKEN_A,
    TOKEN_B,
    [],
    liq,
    ma,
    mb,
  );
  if (collect) {
    return sendVersionedTx(
      wallet,
      [await strategyInstruction('collect_fees', user, rx)],
      [],
      onSubmitted,
      onStage,
    );
  }

  const close = ClmmInstrument.closePositionInstruction(
    CLMM_PROGRAM,
    VAULT_STATE,
    nftMint,
    ata,
    personal,
    true,
  );
  return sendVersionedTx(
    wallet,
    [
      await strategyInstruction('remove_liquidity', user, rx, u(liq, 16), u(ma, 8), u(mb, 8)),
      await strategyInstruction('close_position', user, close),
    ],
    [],
    onSubmitted,
    onStage,
  );
}
