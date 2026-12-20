"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Script from "next/script";
import Link from "next/link";
import "./emi.css";
import {
    CHIPS,
    EmiInputs,
    GRACE_MONTHS,
    MODES,
    MON,
    STORAGE_KEY,
    addMonths,
    buildSchedule,
    dstr,
    getDefaultFormState,
    groupYearly,
    inr,
    parseDate,
    parseNum,
    spanLabel,
    words,
} from "./emiUtils";
import { generateEmiPdf } from "./emiPdf";

type FormStrings = ReturnType<typeof getDefaultFormState>;

const sliderTrackStyle = (val: number, min: number, max: number): React.CSSProperties => {
    const clamped = Math.min(max, Math.max(min, val));
    const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
    return {
        background: `linear-gradient(to right, var(--pur) 0%, var(--pur) ${pct}%, var(--line) ${pct}%, var(--line) 100%)`,
    };
};

export default function EmiCalculatorClient() {
    const [form, setForm] = useState<FormStrings>(getDefaultFormState);
    const [view, setView] = useState<"m" | "y">("m");
    const [toast, setToast] = useState("");
    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
    const [jspdfLoaded, setJspdfLoaded] = useState(false);
    const [svgSize, setSvgSize] = useState({ w: 680, h: 260 });

    const svgRef = useRef<SVGSVGElement | null>(null);
    const emiRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.amt) {
                    setForm((prev) => ({ ...prev, ...parsed }));
                }
            }
        } catch {
            // ignore storage errors
        }
    }, []);

    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(form));
        } catch {
            // ignore storage errors
        }
    }, [form]);

    useEffect(() => {
        const el = svgRef.current;
        if (!el || typeof ResizeObserver === "undefined") return;
        const updateSize = () => {
            if (el.clientWidth > 0 && el.clientHeight > 0) {
                setSvgSize({ w: el.clientWidth, h: el.clientHeight });
            }
        };
        updateSize();
        const ro = new ResizeObserver(updateSize);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    const parsed = useMemo(() => {
        const rv = form.rate.trim();
        const rn = parseFloat(rv);
        const rateErr =
            rv === "" || !Number.isFinite(rn)
                ? "Enter an interest rate, for example 10.5."
                : rn < 0
                  ? "The interest rate cannot be negative."
                  : rn > 30
                    ? "Check the interest rate: education loans are usually between 8% and 16% a year."
                    : "";

        const course = Math.min(6, Math.max(0.5, Math.round(parseNum(form.course) * 2) / 2 || 0.5));
        const o: EmiInputs = {
            amt: parseNum(form.amt),
            rate: Number.isFinite(rn) ? Math.min(30, Math.max(0, rn)) : 0,
            start: form.start,
            course,
            mor: Math.round(course * 12) + GRACE_MONTHS,
            ten: Math.min(360, Math.max(1, Math.round(parseNum(form.ten)) || 1)),
            mode: form.mode,
            part: parseNum(form.part),
            ovr: parseNum(form.ovr),
        };
        return { o, rateErr };
    }, [form]);

    const { o, rateErr } = parsed;
    const isValid = o.amt > 0 && !rateErr;

    const result = useMemo(() => {
        if (!isValid) return null;
        return buildSchedule(o);
    }, [isValid, o]);

    const emiStartPreview = useMemo(() => addMonths(parseDate(o.start), o.mor), [o.start, o.mor]);

    const matrixData = useMemo(() => {
        if (!isValid) return null;
        const base = Math.round(o.rate * 4) / 4;
        const rates = Array.from(
            new Set(
                [-1, -0.5, 0, 0.5, 1]
                    .map((d) => +(base + d).toFixed(2))
                    .filter((v) => v > 0 && v <= 30)
                    .concat(o.rate)
            )
        ).sort((a, b) => a - b);
        const tens = Array.from(new Set([60, 84, 120, 144, 180, o.ten])).sort((a, b) => a - b);
        return {
            rates,
            tens,
            rows: tens.map((t) => ({
                ten: t,
                cells: rates.map((r) => {
                    const x = buildSchedule({ ...o, rate: r, ten: t, ovr: 0 });
                    const on = r === o.rate && t === o.ten && !(o.ovr > 0);
                    return { rate: r, ten: t, emi: x.emi, ti: x.ti, on };
                }),
            })),
        };
    }, [isValid, o]);

    const compareData = useMemo(() => {
        if (!isValid) return null;
        const modes: Array<{ k: "none" | "part" | "full"; t: string; s: string }> = [
            { k: "none", t: "Pay nothing", s: "Interest is added every month" },
            { k: "part", t: "Part payment", s: (o.part > 0 ? inr(o.part) : "₹0") + " a month" },
            { k: "full", t: "Pay full interest", s: "Balance stays at the loan amount" },
        ];
        const items = modes.map((m) => ({ ...m, r: buildSchedule({ ...o, mode: m.k, ovr: 0 }) }));
        const max = Math.max(...items.map((x) => x.r.paid), 1);
        return { items, max };
    }, [isValid, o]);

    const scheduleRows = useMemo(() => {
        if (!result) return [];
        return view === "y" ? groupYearly(result.rows) : result.rows;
    }, [result, view]);

    const warningText = useMemo(() => {
        if (!isValid) return rateErr || "Enter a loan amount.";
        if (!result) return "";
        if (result.paidOff) {
            return `Your part payments clear the loan in month ${result.paidOff} of the moratorium, so no EMIs are needed.`;
        }
        if (result.bad) {
            return "This EMI does not cover the monthly interest, so the loan would never be repaid. Raise the EMI or clear the lender EMI field.";
        }
        if (o.ovr > 0 && Math.abs(result.n - o.ten) > 1) {
            return `At this EMI the loan runs ${result.n} months, not the ${o.ten} chosen. This usually means the balance when EMIs start differs from your lender's.`;
        }
        if (!(o.ovr > 0) && result.n < o.ten) {
            return `With the EMI rounded to whole rupees, this loan is repaid in ${result.n} months instead of ${o.ten}.`;
        }
        return "";
    }, [isValid, rateErr, result, o]);

    const formatMoneyField = (key: "amt" | "part" | "ovr", val: string) => {
        setForm((prev) => ({
            ...prev,
            [key]: val.trim() === "" ? "" : Math.round(parseNum(val)).toLocaleString("en-IN"),
        }));
    };

    const handleDownloadPdf = async () => {
        if (!result || result.bad) {
            setToast("Fix the inputs first.");
            return;
        }
        setIsGeneratingPdf(true);
        try {
            await generateEmiPdf(o, result);
            setToast("PDF downloaded.");
            fetch("/api/ai/track-usage", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({
                    toolKey: "emi_calculator",
                    toolName: "EMI Calculator",
                    route: "/emi",
                    summary: `Downloaded EMI schedule PDF (${words(o.amt)} at ${o.rate}% · EMI ${inr(result.emi)})`,
                }),
            }).catch(() => {});
        } catch {
            setToast("The PDF tool could not load. Check your connection and reload.");
        } finally {
            setIsGeneratingPdf(false);
        }
    };

    const svgChart = useMemo(() => {
        if (!result) return null;
        const W = svgSize.w;
        const H = svgSize.h;
        const pl = 8;
        const pr = 8;
        const pt = 26;
        const pb = 26;
        const pts = [{ bal: o.amt }, ...result.rows];
        const max = Math.max(...pts.map((p) => p.bal), 1) * 1.1;
        const x = (i: number) => pl + ((W - pl - pr) * i) / Math.max(1, pts.length - 1);
        const y = (v: number) => pt + (H - pt - pb) * (1 - v / max);
        const m = Math.min(o.mor, pts.length - 1);

        const buildArea = (a: number, b: number) => {
            let s = `M${x(a)},${y(0)}`;
            for (let i = a; i <= b; i++) {
                s += `L${x(i).toFixed(1)},${y(pts[i].bal).toFixed(1)}`;
            }
            return s + `L${x(b)},${y(0)}Z`;
        };

        const morPath = m > 0 ? buildArea(0, m) : "";
        const emiPath = pts.length - 1 > m ? buildArea(m, pts.length - 1) : "";
        const startLabel = result.rows[0] ? `${MON[result.rows[0].d.getMonth()]} ${result.rows[0].d.getFullYear()}` : "";
        const endLabel = result.end ? `${MON[result.end.getMonth()]} ${result.end.getFullYear()}` : "";
        const showDot = m > 0 && m < pts.length - 1;
        const px = showDot ? x(m) : 0;
        const py = showDot ? y(pts[m].bal) : 0;
        const anchor: "end" | "start" = px > W * 0.6 ? "end" : "start";
        const dx = anchor === "end" ? -8 : 8;

        return { W, H, pl, pr, y0: y(0), morPath, emiPath, startLabel, endLabel, showDot, px, py, anchor, dx, dotBal: pts[m]?.bal ?? 0 };
    }, [result, o.amt, o.mor, svgSize]);

    return (
        <div className="emi-calc-page">
            <Script
                src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"
                strategy="afterInteractive"
                onLoad={() => setJspdfLoaded(true)}
            />
            {jspdfLoaded && (
                <Script
                    src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js"
                    strategy="afterInteractive"
                />
            )}

            <header className="band hero">
                <div className="wrap">
                    <img className="logo" src="/images/vidyaloans-logo-transparent.png" alt="VidyaLoans logo" />
                    <div>
                        <p className="wm">VIDYA LOANS</p>
                        <h1>Education loan EMI calculator</h1>
                        <p>
                            Choose how much you borrow, your interest rate, how long you study and how many years you&apos;ll take to repay. Your EMI and full schedule update as you go.
                        </p>
                    </div>
                </div>
            </header>

            <section className="band">
                <div className="wrap top">
                    <form onSubmit={(e) => e.preventDefault()} autoComplete="off">
                        <div className="f">
                            <div className="fh">
                                <label htmlFor="amt">Loan amount</label>
                                <div className="val">
                                    <span>₹</span>
                                    <input
                                        id="amt"
                                        inputMode="numeric"
                                        value={form.amt}
                                        onChange={(e) => setForm((p) => ({ ...p, amt: e.target.value }))}
                                        onBlur={(e) => formatMoneyField("amt", e.target.value)}
                                    />
                                </div>
                            </div>
                            <input
                                type="range"
                                min={50000}
                                max={15000000}
                                step={50000}
                                value={Math.min(15000000, Math.max(50000, o.amt || 50000))}
                                onChange={(e) => formatMoneyField("amt", e.target.value)}
                                style={sliderTrackStyle(o.amt || 50000, 50000, 15000000)}
                                aria-label="Loan amount slider"
                            />
                            <div className="ends">
                                <span>₹50 thousand</span>
                                <span>₹1.5 crore</span>
                            </div>
                            <div className="chips" style={{ "--n": CHIPS.amt.length } as React.CSSProperties}>
                                {CHIPS.amt.map(([v, t]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        aria-pressed={v === o.amt}
                                        onClick={() => formatMoneyField("amt", String(v))}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                            <p className="hint">{o.amt > 0 ? words(o.amt) : ""}</p>
                        </div>

                        <div className="f">
                            <div className="fh">
                                <label htmlFor="rate">Interest rate</label>
                                <div className="val">
                                    <input
                                        id="rate"
                                        type="number"
                                        step="0.05"
                                        min="0"
                                        max="30"
                                        value={form.rate}
                                        onChange={(e) => setForm((p) => ({ ...p, rate: e.target.value }))}
                                    />
                                    <span>% a year</span>
                                </div>
                            </div>
                            <input
                                type="range"
                                min={6}
                                max={18}
                                step={0.05}
                                value={Math.min(18, Math.max(6, o.rate || 6))}
                                onChange={(e) => setForm((p) => ({ ...p, rate: e.target.value }))}
                                style={sliderTrackStyle(o.rate || 6, 6, 18)}
                                aria-label="Interest rate slider"
                            />
                            <div className="ends">
                                <span>6%</span>
                                <span>18%</span>
                            </div>
                            <div className="chips" style={{ "--n": CHIPS.rate.length } as React.CSSProperties}>
                                {CHIPS.rate.map(([v, t]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        aria-pressed={v === o.rate}
                                        onClick={() => setForm((p) => ({ ...p, rate: String(v) }))}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                            <p className="hint">
                                Use the rate on your sanction letter. Public banks usually charge 8–11%, private lenders and NBFCs 10–14%.
                            </p>
                        </div>

                        <div className="f">
                            <div className="fh">
                                <label htmlFor="course">Course duration</label>
                                <div className="val">
                                    <input
                                        id="course"
                                        type="number"
                                        step="0.5"
                                        min="0.5"
                                        max="6"
                                        value={form.course}
                                        onChange={(e) => setForm((p) => ({ ...p, course: e.target.value }))}
                                    />
                                    <span>years</span>
                                </div>
                            </div>
                            <input
                                type="range"
                                min={0.5}
                                max={6}
                                step={0.5}
                                value={o.course}
                                onChange={(e) => setForm((p) => ({ ...p, course: e.target.value }))}
                                style={sliderTrackStyle(o.course, 0.5, 6)}
                                aria-label="Course duration slider"
                            />
                            <div className="ends">
                                <span>6 months</span>
                                <span>6 years</span>
                            </div>
                            <div className="chips" style={{ "--n": CHIPS.course.length } as React.CSSProperties}>
                                {CHIPS.course.map(([v, t]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        aria-pressed={v === o.course}
                                        onClick={() => setForm((p) => ({ ...p, course: String(v) }))}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                            <p className="hint">
                                Moratorium = course + 1 year = <b>{spanLabel(o.mor)}</b> · EMIs from{" "}
                                <b>
                                    {MON[emiStartPreview.getMonth()]} {emiStartPreview.getFullYear()}
                                </b>
                            </p>
                        </div>

                        {o.mor > 0 && (
                            <fieldset>
                                <legend>While studying, you&apos;ll pay</legend>
                                <div className="seg">
                                    <input
                                        type="radio"
                                        name="mode"
                                        id="m-none"
                                        value="none"
                                        checked={form.mode === "none"}
                                        onChange={() => setForm((p) => ({ ...p, mode: "none" }))}
                                    />
                                    <label htmlFor="m-none">Nothing</label>
                                    <input
                                        type="radio"
                                        name="mode"
                                        id="m-part"
                                        value="part"
                                        checked={form.mode === "part"}
                                        onChange={() => setForm((p) => ({ ...p, mode: "part" }))}
                                    />
                                    <label htmlFor="m-part">Part payment</label>
                                    <input
                                        type="radio"
                                        name="mode"
                                        id="m-full"
                                        value="full"
                                        checked={form.mode === "full"}
                                        onChange={() => setForm((p) => ({ ...p, mode: "full" }))}
                                    />
                                    <label htmlFor="m-full">Full interest</label>
                                </div>

                                {form.mode === "part" && (
                                    <div className="f" style={{ marginTop: 6 }}>
                                        <div className="fh">
                                            <label htmlFor="part">Monthly part payment</label>
                                            <div className="val">
                                                <span>₹</span>
                                                <input
                                                    id="part"
                                                    inputMode="numeric"
                                                    value={form.part}
                                                    onChange={(e) => setForm((p) => ({ ...p, part: e.target.value }))}
                                                    onBlur={(e) => formatMoneyField("part", e.target.value)}
                                                />
                                            </div>
                                        </div>
                                        <input
                                            type="range"
                                            min={0}
                                            max={100000}
                                            step={500}
                                            value={Math.min(100000, Math.max(0, o.part))}
                                            onChange={(e) => formatMoneyField("part", e.target.value)}
                                            style={sliderTrackStyle(o.part, 0, 100000)}
                                            aria-label="Part payment slider"
                                        />
                                    </div>
                                )}
                            </fieldset>
                        )}

                        <div className="f">
                            <div className="fh">
                                <label htmlFor="ten">Repayment period</label>
                                <div className="val">
                                    <input
                                        id="ten"
                                        type="number"
                                        min="1"
                                        max="360"
                                        value={form.ten}
                                        onChange={(e) => setForm((p) => ({ ...p, ten: e.target.value }))}
                                    />
                                    <span>months</span>
                                </div>
                            </div>
                            <input
                                type="range"
                                min={12}
                                max={240}
                                step={6}
                                value={Math.min(240, Math.max(12, o.ten))}
                                onChange={(e) => setForm((p) => ({ ...p, ten: e.target.value }))}
                                style={sliderTrackStyle(o.ten, 12, 240)}
                                aria-label="Repayment period slider"
                            />
                            <div className="ends">
                                <span>1 year</span>
                                <span>20 years</span>
                            </div>
                            <div className="chips" style={{ "--n": CHIPS.ten.length } as React.CSSProperties}>
                                {CHIPS.ten.map(([v, t]) => (
                                    <button
                                        key={v}
                                        type="button"
                                        aria-pressed={v === o.ten}
                                        onClick={() => setForm((p) => ({ ...p, ten: String(v) }))}
                                    >
                                        {t}
                                    </button>
                                ))}
                            </div>
                            <p className="hint">{spanLabel(o.ten)}</p>
                        </div>

                        <details>
                            <summary>More options</summary>
                            <div className="f">
                                <label htmlFor="start" style={{ fontWeight: 800 }}>
                                    First due date
                                </label>
                                <input
                                    id="start"
                                    className="date"
                                    type="date"
                                    value={form.start}
                                    onChange={(e) => setForm((p) => ({ ...p, start: e.target.value }))}
                                />
                                <p className="hint">Usually a month after your first disbursement.</p>
                            </div>
                            <div className="f">
                                <div className="fh">
                                    <label htmlFor="ovr">Lender&apos;s EMI (optional)</label>
                                    <div className="val">
                                        <span>₹</span>
                                        <input
                                            id="ovr"
                                            inputMode="numeric"
                                            placeholder="Auto"
                                            value={form.ovr}
                                            onChange={(e) => setForm((p) => ({ ...p, ovr: e.target.value }))}
                                            onBlur={(e) => formatMoneyField("ovr", e.target.value)}
                                        />
                                    </div>
                                </div>
                                <p className="hint">If your sanction letter states an EMI, enter it to follow your lender&apos;s schedule.</p>
                            </div>
                            <div className="btns" style={{ marginTop: 12 }}>
                                <button type="button" className="btn-calc" onClick={() => setForm(getDefaultFormState())}>
                                    Reset to defaults
                                </button>
                            </div>
                        </details>
                    </form>

                    <div className="res">
                        <div className="emi" ref={emiRef}>
                            <div>
                                <p>Your monthly EMI</p>
                                <div className="big">{!result ? "—" : result.paidOff ? "₹0" : inr(result.emi)}</div>
                            </div>
                            {result && (
                                <p>
                                    {result.paidOff ? (
                                        <>
                                            Paid off while studying
                                            <br />
                                            Total payable <b>{inr(result.paid)}</b>
                                        </>
                                    ) : (
                                        <>
                                            for <b>{result.n} months</b> from{" "}
                                            <b>
                                                {MON[result.emiStart.getMonth()]} {result.emiStart.getFullYear()}
                                            </b>
                                            {o.ovr > 0 && (
                                                <>
                                                    {" "}
                                                    · formula EMI would be <b>{inr(result.calc)}</b>
                                                </>
                                            )}
                                            <br />
                                            Total payable <b>{inr(result.paid)}</b>
                                        </>
                                    )}
                                </p>
                            )}
                        </div>

                        {result && (
                            <p className="choice">
                                <b>{words(o.amt)}</b> at <b>{o.rate}%</b> · <b>{spanLabel(Math.round(o.course * 12))}</b> course + 1 year ={" "}
                                <b>{spanLabel(o.mor)}</b> moratorium, paying{" "}
                                <b>{o.mode === "part" ? `${inr(o.part)} a month` : MODES[o.mode].toLowerCase()}</b> · repay over{" "}
                                <b>{spanLabel(o.ten)}</b>
                            </p>
                        )}

                        {warningText && <p className="warn">{warningText}</p>}

                        <svg
                            ref={svgRef}
                            className="svg-chart"
                            role="img"
                            aria-label="Outstanding balance over time"
                            viewBox={svgChart ? `0 0 ${svgChart.W} ${svgChart.H}` : "0 0 680 260"}
                        >
                            {svgChart && (
                                <>
                                    {svgChart.morPath && <path d={svgChart.morPath} fill="var(--acc2)" />}
                                    {svgChart.emiPath && <path d={svgChart.emiPath} fill="var(--pur)" />}
                                    <line
                                        x1={svgChart.pl}
                                        x2={svgChart.W - svgChart.pr}
                                        y1={svgChart.y0}
                                        y2={svgChart.y0}
                                        stroke="var(--ink)"
                                        strokeWidth="1.5"
                                    />
                                    {svgChart.startLabel && (
                                        <text x={svgChart.pl} y={svgChart.H - 6} textAnchor="start">
                                            {svgChart.startLabel}
                                        </text>
                                    )}
                                    {svgChart.endLabel && (
                                        <text x={svgChart.W - svgChart.pr} y={svgChart.H - 6} textAnchor="end">
                                            {svgChart.endLabel}
                                        </text>
                                    )}
                                    {svgChart.showDot && (
                                        <>
                                            <circle
                                                cx={svgChart.px}
                                                cy={svgChart.py}
                                                r="6"
                                                fill="var(--lav)"
                                                stroke="var(--pur)"
                                                strokeWidth="2"
                                            />
                                            <text
                                                x={svgChart.px + svgChart.dx}
                                                y={svgChart.py - 10}
                                                textAnchor={svgChart.anchor}
                                                style={{ fill: "var(--ink)", fontWeight: 700 }}
                                            >
                                                EMI starts · {inr(svgChart.dotBal)}
                                            </text>
                                        </>
                                    )}
                                </>
                            )}
                        </svg>

                        <div className="key">
                            <span>
                                <i style={{ background: "var(--acc2)" }} />
                                Moratorium — balance grows
                            </span>
                            <span>
                                <i style={{ background: "var(--pur)" }} />
                                EMI period — balance falls
                            </span>
                        </div>

                        <div className="figs">
                            <div className="hot">
                                <span>Interest added while studying</span>
                                <strong>{result ? inr(Math.max(0, result.cap)) : "₹0"}</strong>
                            </div>
                            <div>
                                <span>Balance when EMI starts</span>
                                <strong>{result ? inr(result.B) : "₹0"}</strong>
                            </div>
                            <div>
                                <span>Total interest</span>
                                <strong>{result ? inr(result.ti) : "₹0"}</strong>
                            </div>
                            <div>
                                <span>Debt-free by</span>
                                <strong>{result?.end ? `${MON[result.end.getMonth()]} ${result.end.getFullYear()}` : "—"}</strong>
                            </div>
                        </div>

                        <div className="btns">
                            <button type="button" className="btn-calc pri" disabled={isGeneratingPdf} onClick={handleDownloadPdf}>
                                {isGeneratingPdf ? "Generating PDF..." : "Download PDF"}
                            </button>
                            <Link
                                href="/loan-eligibility"
                                className="btn-calc"
                                title="Eligibility Checker — Coming Soon"
                                style={{ gap: 8 }}
                            >
                                <span>Check Eligibility</span>
                                <span
                                    style={{
                                        fontSize: 10,
                                        fontWeight: 800,
                                        textTransform: "uppercase",
                                        letterSpacing: "0.06em",
                                        padding: "2px 8px",
                                        borderRadius: 999,
                                        background: "#fef3c7",
                                        color: "#b45309",
                                        border: "1px solid #fde68a",
                                    }}
                                >
                                    Coming Soon
                                </span>
                            </Link>
                            <p className="toast" aria-live="polite">
                                {toast}
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {matrixData && (
                <section className="band alt">
                    <div className="wrap">
                        <h2>Your EMI at other rates and repayment periods</h2>
                        <p className="sub">For your loan amount and moratorium. Tap any cell to use that rate and period.</p>
                        <div className="grid-box">
                            <table>
                                <thead>
                                    <tr>
                                        <th>Repay over</th>
                                        {matrixData.rates.map((r) => (
                                            <th key={r}>{r}%</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {matrixData.rows.map((row) => (
                                        <tr key={row.ten}>
                                            <td>
                                                <b>{spanLabel(row.ten)}</b>
                                            </td>
                                            {row.cells.map((cell) => (
                                                <td key={cell.rate} className={cell.on ? "on" : ""}>
                                                    <button
                                                        type="button"
                                                        aria-label={`Use ${cell.rate}% over ${spanLabel(cell.ten)}`}
                                                        onClick={() => {
                                                            setForm((p) => ({
                                                                ...p,
                                                                rate: String(cell.rate),
                                                                ten: String(cell.ten),
                                                                ovr: "",
                                                            }));
                                                            emiRef.current?.scrollIntoView({
                                                                block: "center",
                                                                behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                                                                    ? "auto"
                                                                    : "smooth",
                                                            });
                                                        }}
                                                    >
                                                        <b>{inr(cell.emi)}</b>
                                                        <small>interest {words(cell.ti)}</small>
                                                    </button>
                                                </td>
                                            ))}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </section>
            )}

            {compareData && (
                <section className="band">
                    <div className="wrap">
                        <h2>What you pay while studying changes the total</h2>
                        <p className="sub">Same loan, rate and repayment period; only the moratorium payment changes.</p>
                        <div className="cmp">
                            {compareData.items.map(({ k, t, s, r }) => {
                                const c = Math.min(r.morPaid, r.morInt);
                                return (
                                    <div key={k} className="r">
                                        <div className="t">
                                            <b>
                                                {t}
                                                {k === o.mode ? " · your choice" : ""}
                                            </b>
                                            <small>{s}</small>
                                        </div>
                                        <div>
                                            <div className="bar">
                                                <i className="p" style={{ width: `${(o.amt / compareData.max) * 100}%` }} />
                                                <i className="c" style={{ width: `${(c / compareData.max) * 100}%` }} />
                                                <i className="e" style={{ width: `${((r.paid - o.amt - c) / compareData.max) * 100}%` }} />
                                            </div>
                                            <div className="n">
                                                {r.paidOff ? (
                                                    "Paid off while studying"
                                                ) : (
                                                    <>
                                                        EMI <b>{inr(r.emi)}</b>
                                                    </>
                                                )}{" "}
                                                · total interest <b>{inr(r.ti)}</b> · total paid <b>{inr(r.paid)}</b>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="key">
                            <span>
                                <i style={{ background: "var(--pur)" }} />
                                Loan amount
                            </span>
                            <span>
                                <i style={{ background: "var(--lav)" }} />
                                Interest paid while studying
                            </span>
                            <span>
                                <i style={{ background: "var(--acc2)" }} />
                                Interest paid in EMIs
                            </span>
                        </div>
                    </div>
                </section>
            )}

            {result && (
                <section className="band alt">
                    <div className="wrap">
                        <div className="tools">
                            <h2 style={{ margin: 0 }}>Repayment schedule</h2>
                            <div className="btns">
                                <div className="seg">
                                    <input
                                        type="radio"
                                        name="view"
                                        id="v-m"
                                        value="m"
                                        checked={view === "m"}
                                        onChange={() => setView("m")}
                                    />
                                    <label htmlFor="v-m">Monthly</label>
                                    <input
                                        type="radio"
                                        name="view"
                                        id="v-y"
                                        value="y"
                                        checked={view === "y"}
                                        onChange={() => setView("y")}
                                    />
                                    <label htmlFor="v-y">Yearly</label>
                                </div>
                                <button type="button" className="btn-calc pri" disabled={isGeneratingPdf} onClick={handleDownloadPdf}>
                                    {isGeneratingPdf ? "Generating PDF..." : "Download PDF"}
                                </button>
                            </div>
                        </div>
                        <p className="toast" aria-live="polite">
                            {toast}
                        </p>
                        <div className="scroll">
                            <table className="sched-tbl">
                                <thead>
                                    <tr>
                                        <th>{view === "y" ? "Year" : "Due date"}</th>
                                        <th>Phase</th>
                                        <th>Payment</th>
                                        <th>Principal</th>
                                        <th>Interest</th>
                                        <th>Balance</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {scheduleRows.map((row, idx) => (
                                        <tr key={idx} className={row.ph === "Moratorium" ? "m" : ""}>
                                            <td>{typeof row.d === "string" ? row.d : dstr(row.d)}</td>
                                            <td>{row.ph}</td>
                                            <td>{inr(row.pay)}</td>
                                            <td className={row.prin < 0 ? "neg" : ""}>
                                                {row.prin < 0 ? "−" + inr(-row.prin) : inr(row.prin)}
                                            </td>
                                            <td>{inr(row.int)}</td>
                                            <td>{inr(row.bal)}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </section>
            )}

            <section className="band">
                <div className="wrap">
                    <h2>How this is worked out</h2>
                    <div className="notes">
                        <div>
                            <h3>Monthly interest</h3>
                            <p>
                                Each month&apos;s interest is the outstanding balance × rate ÷ 12, rounded to the rupee, as lenders do on reducing-balance education loans.
                            </p>
                        </div>
                        <div>
                            <h3>Moratorium is course + 1 year</h3>
                            <p>
                                No EMIs are due during your course and for 1 year after it. Any interest you don&apos;t pay then is added to the balance, and next month&apos;s interest is charged on it too.
                            </p>
                        </div>
                        <div>
                            <h3>EMI</h3>
                            <p>
                                EMI = B × r × (1+r)ⁿ ÷ ((1+r)ⁿ − 1), where B is the balance when repayment starts, r the monthly rate and n the months, rounded up to the rupee. The last EMI is trimmed to what is left.
                            </p>
                        </div>
                        <div>
                            <h3>Your lender&apos;s figure may differ</h3>
                            <p>
                                Lenders add interest for the days between disbursement and the first due date and may round the EMI their own way. This is an estimate, not a loan offer.
                            </p>
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}
