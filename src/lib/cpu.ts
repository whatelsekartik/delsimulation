/**
 * cpu.ts — a tiny accumulator machine used by the Computer Organisation labs.
 *
 * ISA (one byte per instruction, operand lives in the low nibble):
 *   0x0n NOP           do nothing
 *   0x1a LDA a          ACC <- M[a]
 *   0x2a STA a          M[a] <- ACC
 *   0x3a ADD a          ACC <- ACC + M[a]
 *   0x4a SUB a          ACC <- ACC - M[a]
 *   0x5a SBN a          ACC <- ACC - M[a]; if ACC < 0 then PC <- a   (IIT-KGP style)
 *   0x6a JMP a          PC <- a
 *   0x70 OUT            OUT_PORT <- ACC
 *   0xF0 HLT            stop fetching
 *
 * Assembler directives: `ORG n` (set next address), `DAT n` / `DB n` (raw word),
 * comments start with `;` or `#`. Labels (`loop:`) are supported.
 */

export const CPU_OPCODES: Record<string, number> = {
  NOP: 0x00,
  LDA: 0x10,
  STA: 0x20,
  ADD: 0x30,
  SUB: 0x40,
  SBN: 0x50,
  JMP: 0x60,
  OUT: 0x70,
  HLT: 0xf0,
};

export const MNEMONIC_BY_HIGH_NIBBLE: Record<number, string> = {
  0x0: "NOP",
  0x1: "LDA",
  0x2: "STA",
  0x3: "ADD",
  0x4: "SUB",
  0x5: "SBN",
  0x6: "JMP",
  0x7: "OUT",
  0xf: "HLT",
};

export interface AsmListingRow {
  line: number;
  source: string;
  addr: number;
  byte: number | null;
}

export interface AssembledProgram {
  code: number[];
  errors: string[];
  listing: AsmListingRow[];
}

/** Two-pass assembler: first collect labels, then emit bytes. */
export function assemble(source: string, memSize = 16): AssembledProgram {
  const lines = (source || "").split(/\r?\n/);
  const errors: string[] = [];
  const listing: AsmListingRow[] = [];
  const labels: Record<string, number> = {};

  const parsed: { addr: number; mnem: string; arg: string; line: number; source: string }[] = [];
  let addr = 0;

  // Pass 1 — labels + addresses
  lines.forEach((raw, idx) => {
    const text = raw.replace(/[;#].*$/, "").trim();
    if (!text) {
      listing.push({ line: idx + 1, source: raw, addr: -1, byte: null });
      return;
    }
    const labelMatch = /^([A-Za-z_][\w]*):?(.*)$/.exec(text);
    let rest = text;
    if (labelMatch && /^\s*$/.test(labelMatch[2] ?? "") === false && labelMatch[1].toUpperCase() in CPU_OPCODES) {
      rest = text;
    } else if (labelMatch && text.endsWith(":")) {
      labels[labelMatch[1].toLowerCase()] = addr;
      rest = labelMatch[2].trim();
      listing.push({ line: idx + 1, source: raw, addr, byte: null });
      if (!rest) return;
    } else if (labelMatch && !(labelMatch[1].toUpperCase() in CPU_OPCODES) && !/^(ORG|DAT|DB)$/i.test(labelMatch[1])) {
      labels[labelMatch[1].toLowerCase()] = addr;
      rest = labelMatch[2].trim();
      listing.push({ line: idx + 1, source: raw, addr, byte: null });
      if (!rest) return;
    }
    const parts = rest.split(/\s+/);
    const mnem = (parts[0] || "").toUpperCase();
    const arg = parts.slice(1).join(" ");
    parsed.push({ addr, mnem, arg, line: idx + 1, source: raw });
    listing.push({ line: idx + 1, source: raw, addr, byte: null });
    if (mnem === "ORG") {
      const n = parseNum(arg);
      if (n === null) errors.push(`line ${idx + 1}: ORG needs a number`);
      else addr = n;
    } else {
      // SBN is the only two-byte instruction (opcode + branch target).
      addr += mnem === "SBN" ? 2 : 1;
    }
  });

  // Pass 2 — emit
  const code: number[] = new Array(memSize).fill(0);
  for (const p of parsed) {
    const set = (byte: number) => {
      if (p.addr < 0 || p.addr >= memSize) {
        errors.push(`line ${p.line}: address ${p.addr} is outside memory (0..${memSize - 1})`);
        return;
      }
      code[p.addr] = byte & 0xff;
      const row = listing.find((l) => l.line === p.line && l.byte === null);
      if (row) row.byte = byte & 0xff;
    };
    const argNum = (): number | null => {
      const key = p.arg.trim().toLowerCase();
      if (key in labels) return labels[key];
      return parseNum(p.arg);
    };
    switch (p.mnem) {
      case "NOP":
        set(0x00);
        break;
      case "OUT":
        set(0x70);
        break;
      case "HLT":
        set(0xf0);
        break;
      case "ORG":
        break;
      case "DAT":
      case "DB": {
        const n = argNum();
        if (n === null) errors.push(`line ${p.line}: ${p.mnem} needs a number or label`);
        else set(n);
        break;
      }
      case "SBN": {
        // Two-byte form: `SBN src, target`
        const parts = p.arg.split(",").map((s) => s.trim());
        const src = parseOperand(parts[0], labels);
        const target = parseOperand(parts[1], labels);
        if (src === null) errors.push(`line ${p.line}: SBN needs a source address`);
        if (target === null) errors.push(`line ${p.line}: SBN needs a branch target`);
        if (src !== null && (src < 0 || src > 15)) errors.push(`line ${p.line}: operand ${src} must fit in 4 bits`);
        if (src !== null && target !== null) {
          set(CPU_OPCODES.SBN | (src & 0x0f));
          if (p.addr + 1 < memSize) {
            code[p.addr + 1] = target & 0xff;
            const row = listing.find((l) => l.line === p.line && l.byte === null);
            if (row) row.byte = CPU_OPCODES.SBN | (src & 0x0f);
          }
        }
        break;
      }
      case "LDA":
      case "STA":
      case "ADD":
      case "SUB":
      case "JMP": {
        const n = argNum();
        if (n === null) {
          errors.push(`line ${p.line}: ${p.mnem} needs an address operand`);
          break;
        }
        if (n < 0 || n > 15) errors.push(`line ${p.line}: operand ${n} must fit in 4 bits (0..15)`);
        set(CPU_OPCODES[p.mnem] | (n & 0x0f));
        break;
      }
      default:
        errors.push(`line ${p.line}: unknown instruction "${p.mnem}"`);
    }
  }
  return { code, errors, listing };
}

function parseOperand(text: string | undefined, labels: Record<string, number>): number | null {
  if (text === undefined) return null;
  const key = text.trim().toLowerCase();
  if (!key) return null;
  if (key in labels) return labels[key];
  return parseNum(key);
}

function parseNum(text: string): number | null {
  const t = (text || "").trim();
  if (!t) return null;
  if (/^0x[0-9a-f]+$/i.test(t)) return parseInt(t.slice(2), 16);
  if (/^-?\d+$/.test(t)) return parseInt(t, 10);
  if (/^[0-9a-f]{2}h$/i.test(t)) return parseInt(t.slice(0, -1), 16);
  return null;
}

export const DATAPATH_PHASES = ["FETCH", "DECODE", "EXECUTE", "WRITEBACK"] as const;

export interface CpuState {
  pc: number;
  acc: number;
  ir: number;
  mem: number[];
  halted: boolean;
  outPort: number;
  inPort: number;
  z: boolean;
  n: boolean;
  cout: boolean;
  phase: number;
  lastMnemonic: string;
  memAddr: number;
  memData: number;
  memWrite: boolean;
  cycles: number;
  trace: { cycle: number; addr: number; mnemonic: string; acc: number; pc: number }[];
}

export function cpuInit(memSize: number, code: number[], inPort = 0): CpuState {
  const mem = new Array(memSize).fill(0);
  for (let i = 0; i < code.length && i < memSize; i++) mem[i] = code[i] & 0xff;
  return {
    pc: 0,
    acc: 0,
    ir: 0,
    mem,
    halted: false,
    outPort: 0,
    inPort,
    z: true,
    n: false,
    cout: false,
    phase: 0,
    lastMnemonic: "—",
    memAddr: 0,
    memData: 0,
    memWrite: false,
    cycles: 0,
    trace: [],
  };
}

const maskOf = (width: number) => (1 << width) - 1;
const toSigned = (v: number, width: number) => (v & (1 << (width - 1)) ? v - (1 << width) : v);

/** Execute exactly one instruction (one machine cycle). Returns a fresh state. */
export function cpuStep(prev: CpuState, width = 8): CpuState {
  const mask = maskOf(width);
  if (prev.halted) return { ...prev, phase: 0, memWrite: false };
  const s: CpuState = {
    ...prev,
    mem: prev.mem.slice(),
    trace: prev.trace.slice(),
    memWrite: false,
    cycles: prev.cycles + 1,
  };
  const pcAddr = s.pc & mask;
  const instr = s.mem[pcAddr] ?? 0;
  s.ir = instr;
  const op = (instr >> 4) & 0xf;
  const operand = instr & 0x0f;
  const mnemonic = MNEMONIC_BY_HIGH_NIBBLE[op] ?? "???";
  s.lastMnemonic = mnemonic;
  s.memAddr = operand;
  s.memData = s.mem[operand] ?? 0;
  let nextPc = pcAddr + 1;

  switch (op) {
    case 0x0: // NOP
      break;
    case 0x1: // LDA
      s.acc = s.mem[operand] ?? 0;
      break;
    case 0x2: // STA
      s.mem[operand] = s.acc & mask;
      s.memAddr = operand;
      s.memData = s.acc & mask;
      s.memWrite = true;
      break;
    case 0x3: {
      // ADD
      const total = s.acc + (s.mem[operand] ?? 0);
      s.cout = total > mask;
      s.acc = total & mask;
      break;
    }
    case 0x4:
      s.acc = (s.acc - (s.mem[operand] ?? 0)) & mask;
      break;
    case 0x5: {
      // SBN — two bytes: subtract M[operand]; if the result is negative the
      // branch target lives in the following memory word.
      nextPc = pcAddr + 2;
      const res = s.acc - (s.mem[operand] ?? 0);
      s.acc = res & mask;
      if (toSigned(s.acc, width) < 0) nextPc = s.mem[pcAddr + 1] ?? nextPc;
      break;
    }
    case 0x6:
      nextPc = operand;
      break;
    case 0x7:
      s.outPort = s.acc & mask;
      break;
    case 0xf:
      s.halted = true;
      break;
    default:
      break;
  }

  s.z = (s.acc & mask) === 0;
  s.n = toSigned(s.acc & mask, width) < 0;
  s.pc = nextPc & mask;
  s.phase = 3; // finished in WRITEBACK; the UI animates 0..3 between edges
  if (s.trace.length > 512) s.trace.shift();
  s.trace.push({ cycle: s.cycles, addr: pcAddr, mnemonic, acc: s.acc & mask, pc: s.pc });
  return s;
}

export const DEMO_PROGRAM = `; Lab 16 — repeated subtraction loop (SBN)
; Subtract M[8] from ACC until the result goes negative, then report it.
      LDA 12        ; ACC <- start value (7)
loop: SBN 8, done   ; ACC <- ACC - M[8]; if ACC < 0 jump to done
      JMP loop
done: OUT           ; publish the result on the output port
      STA 13
      HLT
ORG 8
      DAT 3         ; divisor
ORG 12
      DAT 7         ; start value
ORG 13
      DAT 0`;
