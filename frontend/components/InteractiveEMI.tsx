"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
    GRACE_MONTHS,
    STORAGE_KEY,
    buildSchedule,
    getDefaultFormState,
    inr,
    parseNum,
    spanLabel,
    words,
} from "@/app/(public)/emi/emiUtils";

export default function InteractiveEMI() {
    const [loanAmount, setLoanAmount] = useState(2000000); // ₹20,00,000
    const [interestRate, setInterestRate] = useState(10.5);
    const [courseYears, setCourseYears] = useState(2);
    const [tenureYears, setTenureYears] = useState(10); // repayment years
    const [studyMode, setStudyMode] = useState<"none" | "full">("none");

    useEffect(() => {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (parsed?.amt) {
                const amt = parseNum(parsed.amt);
                if (amt >= 50000 && amt <= 15000000) setLoanAmount(amt);
            }
            if (parsed?.rate) {
                const rate = parseFloat(parsed.rate);
                if (Number.isFinite(rate) && rate >= 6 && rate <= 18) setInterestRate(rate);
            }
            if (parsed?.course) {
                const course = parseFloat(parsed.course);
                if (Number.isFinite(course) && course >= 0.5 && course <= 6) setCourseYears(course);
            }
            if (parsed?.ten) {
                const months = parseNum(parsed.ten);
                if (months >= 12 && months <= 240) setTenureYears(Math.max(1, Math.round(months / 12)));
            }
            if (parsed?.mode === "full") setStudyMode("full");
        } catch {
            // ignore storage errors
        }
    }, []);

    const syncToStorage = (
        nextAmt = loanAmount,
        nextRate = interestRate,
        nextCourse = courseYears,
        nextTenureYears = tenureYears,
        nextMode = studyMode
    ) => {
        try {
            const existingRaw = localStorage.getItem(STORAGE_KEY);
            const existing = existingRaw ? JSON.parse(existingRaw) : getDefaultFormState();
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({
                    ...getDefaultFormState(),
                    ...existing,
                    amt: Math.round(nextAmt).toLocaleString("en-IN"),
                    rate: String(nextRate),
                    course: String(nextCourse),
                    ten: String(nextTenureYears * 12),
                    mode: nextMode,
                })
            );
        } catch {
            // ignore storage errors
        }
    };

    const result = useMemo(() => {
        const defaults = getDefaultFormState();
        return buildSchedule({
            amt: loanAmount,
            rate: interestRate,
            start: defaults.start,
            course: courseYears,
            mor: Math.round(courseYears * 12) + GRACE_MONTHS,
            ten: tenureYears * 12,
            mode: studyMode,
            part: 0,
            ovr: 0,
        });
    }, [loanAmount, interestRate, courseYears, tenureYears, studyMode]);

    const principalPercent = result.paid > 0 ? (loanAmount / result.paid) * 100 : 100;

    return (
        <div className="bg-white/70 backdrop-blur-md p-8 rounded-xl shadow-2xl border border-gray-100">
            <div className="space-y-6">
                {/* Loan Amount Slider */}
                <div>
                    <div className="flex justify-between mb-2">
                        <label htmlFor="interactive-emi-amount" className="text-[12px] font-black uppercase tracking-widest text-gray-700">
                            Loan Amount
                        </label>
                        <span className="text-[#6605c7] font-black text-[13px]">
                            {inr(loanAmount)} ({words(loanAmount)})
                        </span>
                    </div>
                    <input
                        id="interactive-emi-amount"
                        type="range"
                        aria-label="Loan Amount"
                        min={100000}
                        max={10000000}
                        step={50000}
                        value={loanAmount}
                        onChange={(e) => {
                            const v = Number(e.target.value);
                            setLoanAmount(v);
                            syncToStorage(v, interestRate, courseYears, tenureYears, studyMode);
                        }}
                        className="w-full h-1.5 bg-gray-100 rounded-full appearance-none cursor-pointer accent-[#6605c7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7] focus-visible:ring-offset-2"
                        style={{
                            background: `linear-gradient(to right, #6605c7 ${((loanAmount - 100000) / (10000000 - 100000)) * 100}%, #f3f4f6 ${((loanAmount - 100000) / (10000000 - 100000)) * 100}%)`,
                        }}
                    />
                    <div className="flex justify-between mt-1.5">
                        <span className="text-[11px] text-gray-500 font-bold">₹1L</span>
                        <span className="text-[11px] text-gray-500 font-bold">₹1Cr</span>
                    </div>
                </div>

                {/* Interest Rate Slider */}
                <div>
                    <div className="flex justify-between mb-2">
                        <label htmlFor="interactive-emi-rate" className="text-[12px] font-black uppercase tracking-widest text-gray-700">
                            Interest Rate
                        </label>
                        <span className="text-[#6605c7] font-black text-[13px]">
                            {interestRate.toFixed(1)}%
                        </span>
                    </div>
                    <input
                        id="interactive-emi-rate"
                        type="range"
                        aria-label="Interest Rate"
                        min={7}
                        max={18}
                        step={0.1}
                        value={interestRate}
                        onChange={(e) => {
                            const v = Number(e.target.value);
                            setInterestRate(v);
                            syncToStorage(loanAmount, v, courseYears, tenureYears, studyMode);
                        }}
                        className="w-full h-1.5 bg-gray-100 rounded-full appearance-none cursor-pointer accent-[#6605c7] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6605c7] focus-visible:ring-offset-2"
                        style={{
                            background: `linear-gradient(to right, #6605c7 ${((interestRate - 7) / (18 - 7)) * 100}%, #f3f4f6 ${((interestRate - 7) / (18 - 7)) * 100}%)`,
                        }}
                    />
                    <div className="flex justify-between mt-1.5">
                        <span className="text-[11px] text-gray-500 font-bold">7%</span>
                        <span className="text-[11px] text-gray-500 font-bold">18%</span>
                    </div>
                </div>

                {/* Course + Repayment Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <div className="flex justify-between mb-2">
                            <label htmlFor="interactive-emi-course" className="text-[11px] font-black uppercase tracking-widest text-gray-700">
                                Course
                            </label>
                            <span className="text-[#6605c7] font-black text-[12px]">
                                {courseYears} {courseYears === 1 ? "Yr" : "Yrs"}
                            </span>
                        </div>
                        <input
                            id="interactive-emi-course"
                            type="range"
                            aria-label="Course Duration"
                            min={1}
                            max={5}
                            step={0.5}
                            value={courseYears}
                            onChange={(e) => {
                                const v = Number(e.target.value);
                                setCourseYears(v);
                                syncToStorage(loanAmount, interestRate, v, tenureYears, studyMode);
                            }}
                            className="w-full h-1.5 bg-gray-100 rounded-full appearance-none cursor-pointer accent-[#6605c7]"
                            style={{
                                background: `linear-gradient(to right, #6605c7 ${((courseYears - 1) / (5 - 1)) * 100}%, #f3f4f6 ${((courseYears - 1) / (5 - 1)) * 100}%)`,
                            }}
                        />
                        <div className="text-[10px] text-gray-400 font-semibold mt-1">
                            Moratorium: {spanLabel(Math.round(courseYears * 12) + GRACE_MONTHS)}
                        </div>
                    </div>

                    <div>
                        <div className="flex justify-between mb-2">
                            <label htmlFor="interactive-emi-tenure" className="text-[11px] font-black uppercase tracking-widest text-gray-700">
                                Repayment
                            </label>
                            <span className="text-[#6605c7] font-black text-[12px]">
                                {tenureYears} {tenureYears === 1 ? "Yr" : "Yrs"}
                            </span>
                        </div>
                        <input
                            id="interactive-emi-tenure"
                            type="range"
                            aria-label="Loan Tenure"
                            min={1}
                            max={20}
                            step={1}
                            value={tenureYears}
                            onChange={(e) => {
                                const v = Number(e.target.value);
                                setTenureYears(v);
                                syncToStorage(loanAmount, interestRate, courseYears, v, studyMode);
                            }}
                            className="w-full h-1.5 bg-gray-100 rounded-full appearance-none cursor-pointer accent-[#6605c7]"
                            style={{
                                background: `linear-gradient(to right, #6605c7 ${((tenureYears - 1) / (20 - 1)) * 100}%, #f3f4f6 ${((tenureYears - 1) / (20 - 1)) * 100}%)`,
                            }}
                        />
                        <div className="text-[10px] text-gray-400 font-semibold mt-1">
                            {tenureYears * 12} monthly EMIs
                        </div>
                    </div>
                </div>

                {/* While studying toggle */}
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-purple-50/70 border border-purple-100">
                    <span className="text-[11px] font-bold text-gray-700">During study moratorium:</span>
                    <div className="flex gap-1">
                        <button
                            type="button"
                            onClick={() => {
                                setStudyMode("none");
                                syncToStorage(loanAmount, interestRate, courseYears, tenureYears, "none");
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                studyMode === "none" ? "bg-[#6605c7] text-white" : "bg-white text-gray-600 hover:bg-gray-50"
                            }`}
                        >
                            Pay Nothing
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setStudyMode("full");
                                syncToStorage(loanAmount, interestRate, courseYears, tenureYears, "full");
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                                studyMode === "full" ? "bg-[#6605c7] text-white" : "bg-white text-gray-600 hover:bg-gray-50"
                            }`}
                        >
                            Pay Interest
                        </button>
                    </div>
                </div>

                {/* Results */}
                <div className="pt-5 border-t border-gray-100">
                    <div className="flex h-2.5 rounded-full overflow-hidden mb-4">
                        <div
                            className="bg-[#6605c7] rounded-l-full transition-all duration-500"
                            style={{ width: `${principalPercent}%` }}
                        />
                        <div
                            className="bg-[#e7e1f7] rounded-r-full transition-all duration-500"
                            style={{ width: `${100 - principalPercent}%` }}
                        />
                    </div>
                    <div className="flex justify-between mb-4">
                        <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-[#6605c7]" />
                            <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Principal</span>
                        </div>
                        <div className="flex items-center gap-2">
                            <div className="w-2.5 h-2.5 rounded-full bg-[#e7e1f7]" />
                            <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Total Interest</span>
                        </div>
                    </div>

                    <div className="text-center mb-4">
                        <div className="text-[11px] text-gray-400 font-black uppercase tracking-widest mb-1">
                            Monthly EMI
                        </div>
                        <div className="text-4xl font-black text-gray-900 font-sans tabular-nums transition-all">
                            {inr(result.emi)}
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5 mb-5">
                        <div className="p-2.5 rounded-lg bg-gray-50/80 text-center">
                            <div className="text-[9px] text-gray-400 font-bold uppercase tracking-wider mb-1">Study Interest</div>
                            <div className="text-xs font-black text-gray-700 tabular-nums">{inr(Math.max(0, result.cap))}</div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-gray-50/80 text-center">
                            <div className="text-[9px] text-gray-400 font-bold uppercase tracking-wider mb-1">Total Interest</div>
                            <div className="text-xs font-black text-gray-700 tabular-nums">{inr(result.ti)}</div>
                        </div>
                        <div className="p-2.5 rounded-lg bg-gray-50/80 text-center">
                            <div className="text-[9px] text-gray-400 font-bold uppercase tracking-wider mb-1">Total Payable</div>
                            <div className="text-xs font-black text-gray-700 tabular-nums">{inr(result.paid)}</div>
                        </div>
                    </div>

                    <Link
                        href="/emi"
                        className="block w-full text-center py-3.5 rounded-xl font-bold text-white text-[13px] transition-all hover:opacity-90 hover:-translate-y-0.5"
                        style={{ background: "linear-gradient(135deg, #6605c7, #8b24e5)", boxShadow: "0 8px 32px rgba(102,5,199,0.3)" }}
                    >
                        Full Calculator & Schedule →
                    </Link>
                </div>
            </div>
        </div>
    );
}
