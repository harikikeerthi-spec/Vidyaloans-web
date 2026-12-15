export interface EmiInputs {
    amt: number;
    rate: number;
    start: string;
    course: number;
    mor: number;
    ten: number;
    mode: "none" | "part" | "full";
    part: number;
    ovr: number;
}

export interface ScheduleRow {
    d: Date;
    ph: "Moratorium" | "EMI";
    pay: number;
    prin: number;
    int: number;
    bal: number;
}

export interface YearlyRow {
    d: string;
    ph: string;
    pay: number;
    prin: number;
    int: number;
    bal: number;
}

export interface EmiResult {
    rows: ScheduleRow[];
    B: number;
    calc: number;
    emi: number;
    cap: number;
    morInt: number;
    morPaid: number;
    emiInt: number;
    ti: number;
    paid: number;
    n: number;
    bad: boolean;
    paidOff: number;
    emiStart: Date;
    end: Date | null;
}

export const GRACE_MONTHS = 12;
export const STORAGE_KEY = "vidyaloans-emi-v3";

export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const MODES: Record<"none" | "part" | "full", string> = {
    none: "Nothing",
    part: "Part payment",
    full: "Full interest",
};

export const CHIPS = {
    amt: [
        [500000, "₹5L"],
        [1000000, "₹10L"],
        [2000000, "₹20L"],
        [4000000, "₹40L"],
        [7500000, "₹75L"],
        [10000000, "₹1Cr"],
    ],
    rate: [
        [8.5, "8.5%"],
        [9.5, "9.5%"],
        [10.5, "10.5%"],
        [11.5, "11.5%"],
        [12.5, "12.5%"],
        [13.5, "13.5%"],
    ],
    course: [
        [1, "1 yr"],
        [2, "2 yrs"],
        [3, "3 yrs"],
        [4, "4 yrs"],
        [5, "5 yrs"],
    ],
    ten: [
        [60, "5 yrs"],
        [84, "7 yrs"],
        [120, "10 yrs"],
        [144, "12 yrs"],
        [180, "15 yrs"],
    ],
} as const;

export const inr = (n: number): string => "₹" + Math.round(n).toLocaleString("en-IN");
export const rs = (n: number): string => "Rs. " + Math.round(n).toLocaleString("en-IN");

export const parseNum = (v: unknown): number => {
    const x = parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
    return Number.isFinite(x) ? x : 0;
};

export const words = (n: number): string =>
    n >= 1e7
        ? "₹" + +(n / 1e7).toFixed(2) + " crore"
        : n >= 1e5
          ? "₹" + +(n / 1e5).toFixed(2) + " lakh"
          : n >= 1e3
            ? "₹" + +(n / 1e3).toFixed(1) + " thousand"
            : inr(n);

export const parseDate = (s?: string): Date => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || "");
    if (!m) {
        const t = new Date();
        return new Date(t.getFullYear(), t.getMonth() + 1, t.getDate());
    }
    return new Date(+m[1], +m[2] - 1, +m[3]);
};

export const addMonths = (d: Date, k: number): Date => {
    const x = new Date(d.getFullYear(), d.getMonth() + k, 1);
    x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()));
    return x;
};

export const dstr = (d: Date): string =>
    String(d.getDate()).padStart(2, "0") + " " + MON[d.getMonth()] + " " + d.getFullYear();

export const isoDate = (d: Date): string =>
    d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

export const spanLabel = (t: number): string => {
    const y = Math.floor(t / 12);
    const mm = t % 12;
    return (
        (y ? y + " year" + (y > 1 ? "s" : "") : "") +
        (y && mm ? " " : "") +
        (mm ? mm + " month" + (mm > 1 ? "s" : "") : "") || "0 months"
    );
};

export function getDefaultFormState() {
    return {
        amt: "20,00,000",
        rate: "10.5",
        start: isoDate(addMonths(new Date(), 1)),
        course: "2",
        ten: "120",
        mode: "none" as "none" | "part" | "full",
        part: "5,000",
        ovr: "",
    };
}

export function emiFor(B: number, r: number, n: number): number {
    if (n <= 0) return B;
    if (r === 0) return B / n;
    const f = (1 + r) ** n;
    return (B * r * f) / (f - 1);
}

function lastPay(B: number, r: number, e: number, n: number): number {
    let b = B;
    for (let i = 0; i < n; i++) {
        const int = Math.round(b * r);
        if (i === n - 1) return b + int;
        const p = e - int;
        if (p >= b) return -1;
        b -= p;
    }
    return 0;
}

export function fitEmi(B: number, r: number, n: number): number {
    if (B <= 0) return 0;
    let e = Math.ceil(emiFor(B, r, n));
    while (lastPay(B, r, e, n) > e) e++;
    while (e > 1) {
        const lp = lastPay(B, r, e - 1, n);
        if (lp >= 0 && lp <= e - 1) e--;
        else break;
    }
    return e;
}

export function buildSchedule(o: EmiInputs): EmiResult {
    const r = o.rate / 1200;
    const d0 = parseDate(o.start);
    const rows: ScheduleRow[] = [];
    let b = o.amt;
    let k = 0;
    let morInt = 0;
    let morPaid = 0;
    let paidOff = 0;

    for (let i = 0; i < o.mor; i++) {
        const int = Math.round(b * r);
        const pay = o.mode === "none" ? 0 : o.mode === "full" ? int : Math.min(o.part, b + int);
        b = b + int - pay;
        morInt += int;
        morPaid += pay;
        rows.push({ d: addMonths(d0, k++), ph: "Moratorium", pay, prin: pay - int, int, bal: b });
        if (b <= 0) {
            paidOff = i + 1;
            break;
        }
    }

    const B = b;
    const calc = fitEmi(B, r, o.ten);
    const emi = o.ovr > 0 ? Math.round(o.ovr) : calc;
    let emiInt = 0;
    let bad = false;
    let n = 0;

    while (b > 0 && n < 1200) {
        const int = Math.round(b * r);
        let p = emi - int;
        if (p <= 0) {
            bad = true;
            break;
        }
        if (p > b || (o.ovr <= 0 && n === o.ten - 1)) p = b;
        b -= p;
        emiInt += int;
        n++;
        rows.push({ d: addMonths(d0, k++), ph: "EMI", pay: p + int, prin: p, int, bal: b });
    }

    const ti = morInt + emiInt;
    return {
        rows,
        B,
        calc,
        emi,
        cap: B - o.amt,
        morInt,
        morPaid,
        emiInt,
        ti,
        paid: o.amt + ti,
        n,
        bad,
        paidOff,
        emiStart: addMonths(d0, o.mor),
        end: rows.length ? rows[rows.length - 1].d : null,
    };
}

export function groupYearly(rows: ScheduleRow[]): YearlyRow[] {
    const g = new Map<number, { d: string; pay: number; prin: number; int: number; bal: number; phs: Set<string> }>();
    for (const r of rows) {
        const y = r.d.getFullYear();
        const a = g.get(y) || { d: String(y), pay: 0, prin: 0, int: 0, bal: 0, phs: new Set<string>() };
        a.pay += r.pay;
        a.prin += r.prin;
        a.int += r.int;
        a.bal = r.bal;
        a.phs.add(r.ph);
        g.set(y, a);
    }
    return [...g.values()].map((a) => ({
        d: a.d,
        ph: [...a.phs].join(" + "),
        pay: a.pay,
        prin: a.prin,
        int: a.int,
        bal: a.bal,
    }));
}
