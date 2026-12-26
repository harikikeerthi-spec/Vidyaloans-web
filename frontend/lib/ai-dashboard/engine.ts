// AI Student Dashboard: Code-driven calculation & 3-agent tool engine
// All financial calculations happen deterministically in code.

export interface StudentAiProfile {
    userId: string;
    fullName: string;
    isUnder18: boolean;
    guardianEmail?: string;
    country: string;
    course: string;
    marks: string;
    marksScale: "CGPA (10)" | "Percentage (%)" | "GPA (4.0)";
    intake: string;
    budgetInr: number;
    familyContributionInr: number;
    coApplicantIncomeInr: number;
    hasCollateral: boolean;
    updatedAt: string;
}

export interface UniversityCourseRecord {
    id: string;
    university: string;
    country: string;
    course: string;
    tuitionInr: number;
    livingCostInr: number;
    durationMonths: number;
    requirements: string;
    intake: string;
    sourceUrl: string;
    dateChecked: string;
    isSampleData: boolean;
}

export interface ScholarshipRecord {
    id: string;
    name: string;
    country: string;
    amountInr: number;
    amountLabel: string;
    eligibility: string;
    minMarksPercent?: number;
    deadline: string;
    officialLink: string;
    dateChecked: string;
    isSampleData: boolean;
}

export interface LenderRuleRecord {
    id: string;
    lender: string;
    shortName: string;
    minLoanInr: number;
    maxLoanInr: number;
    collateralFreeLimitInr: number;
    rateMin: number;
    rateMax: number;
    collateralRule: string;
    interestMethod: "Simple during study" | "Compounded monthly during study";
    dateChecked: string;
    features: string[];
}

export interface ConsentRecord {
    granted: boolean;
    purpose: string;
    sharedWith: string[];
    grantedAt: string | null;
    withdrawnAt: string | null;
}

export interface FundingPlanSnapshot {
    totalCostInr: number;
    familyContributionInr: number;
    confirmedScholarshipsInr: number;
    fundingGapInr: number;
    assumptions: string[];
    updatedAt: string;
}

export interface EmiCalculationResult {
    principalInr: number;
    effectivePrincipalInr: number;
    annualRatePercent: number;
    tenureMonths: number;
    studyPeriodMonths: number;
    compoundDuringStudy: boolean;
    monthlyEmiInr: number;
    totalPayableInr: number;
    totalInterestInr: number;
}

export const SAMPLE_SCHOLARSHIPS: ScholarshipRecord[] = [
    {
        id: "sch-1",
        name: "Chevening Scholarships (UK)",
        country: "UK",
        amountInr: 3500000,
        amountLabel: "Full Tuition + Living Stipend",
        eligibility: "2+ years work experience, strong leadership, unconditional UK offer",
        minMarksPercent: 65,
        deadline: "2026-11-05",
        officialLink: "https://www.chevening.org",
        dateChecked: "2026-12-01",
        isSampleData: true,
    },
    {
        id: "sch-2",
        name: "DAAD Postgraduate Scholarship",
        country: "Germany",
        amountInr: 1100000,
        amountLabel: "€934/month + Travel Allowance",
        eligibility: "Bachelor's degree within 6 years, 2+ years work exp for development-related tracks",
        minMarksPercent: 70,
        deadline: "2026-10-15",
        officialLink: "https://www.daad.de",
        dateChecked: "2026-12-01",
        isSampleData: true,
    },
    {
        id: "sch-3",
        name: "JN Tata Endowment Loan Scholarship",
        country: "Global",
        amountInr: 1000000,
        amountLabel: "Up to ₹10,00,000",
        eligibility: "Indian graduate with 60%+ marks admitted to recognized overseas university",
        minMarksPercent: 60,
        deadline: "2026-03-15",
        officialLink: "https://jntataendowment.org",
        dateChecked: "2026-12-01",
        isSampleData: true,
    },
    {
        id: "sch-4",
        name: "Australia Awards / Destination Australia",
        country: "Australia",
        amountInr: 850000,
        amountLabel: "Up to AUD 15,000/year",
        eligibility: "Enrolled at participating Australian regional or metro campus",
        minMarksPercent: 65,
        deadline: "2026-04-30",
        officialLink: "https://www.studyinaustralia.gov.au",
        dateChecked: "2026-12-01",
        isSampleData: true,
    },
    {
        id: "sch-5",
        name: "Fulbright-Nehru Master's Fellowship",
        country: "USA",
        amountInr: 2500000,
        amountLabel: "Tuition + J-1 Visa + Living Support",
        eligibility: "Indian citizen, 3+ years work experience, 55%+ marks",
        minMarksPercent: 55,
        deadline: "2026-05-15",
        officialLink: "https://www.usief.org.in",
        dateChecked: "2026-12-01",
        isSampleData: true,
    },
];

export const DEFAULT_LENDER_RULES: LenderRuleRecord[] = [
    {
        id: "hdfc-credila",
        lender: "HDFC Credila",
        shortName: "Credila",
        minLoanInr: 100000,
        maxLoanInr: 15000000,
        collateralFreeLimitInr: 7500000,
        rateMin: 9.75,
        rateMax: 12.25,
        collateralRule: "Unsecured up to ₹75L for prime universities; collateral required above ₹75L.",
        interestMethod: "Simple during study",
        dateChecked: "2026-12-01",
        features: ["Up to 100% Cost Coverage", "Pre-Visa Disbursal", "Tax Benefit u/s 80E"],
    },
    {
        id: "idfc-first",
        lender: "IDFC FIRST Bank",
        shortName: "IDFC",
        minLoanInr: 100000,
        maxLoanInr: 15000000,
        collateralFreeLimitInr: 5000000,
        rateMin: 9.5,
        rateMax: 11.9,
        collateralRule: "Collateral-free up to ₹50L based on university tier and co-applicant income.",
        interestMethod: "Compounded monthly during study",
        dateChecked: "2026-12-01",
        features: ["Fast Digital Sanction", "15-Year Tenure", "Flexible Moratorium"],
    },
    {
        id: "avanse",
        lender: "Avanse Financial Services",
        shortName: "Avanse",
        minLoanInr: 100000,
        maxLoanInr: 12500000,
        collateralFreeLimitInr: 4000000,
        rateMin: 10.25,
        rateMax: 13.5,
        collateralRule: "Unsecured up to ₹40L; higher amounts require tangible collateral.",
        interestMethod: "Simple during study",
        dateChecked: "2026-12-01",
        features: ["Living Expenses Covered", "Quick Sanction Letter", "Bridge Loan Option"],
    },
    {
        id: "auxilo",
        lender: "Auxilo Finserve",
        shortName: "Auxilo",
        minLoanInr: 100000,
        maxLoanInr: 10000000,
        collateralFreeLimitInr: 4000000,
        rateMin: 10.5,
        rateMax: 13.25,
        collateralRule: "Unsecured up to ₹40L for STEM & MBA programs.",
        interestMethod: "Compounded monthly during study",
        dateChecked: "2026-12-01",
        features: ["100% Tuition + Living", "Pre-Admission Sanction"],
    },
];

// ── Deterministic Calculation Functions ─────────────────────────────────────────

export function calculateFundingGap(
    totalCostInr: number,
    familyContributionInr: number,
    confirmedScholarshipsInr: number
): number {
    const cost = Math.max(0, Number(totalCostInr) || 0);
    const family = Math.max(0, Number(familyContributionInr) || 0);
    const scholarships = Math.max(0, Number(confirmedScholarshipsInr) || 0);
    return Math.max(0, Math.round(cost - family - scholarships));
}

export function calculateEmi(
    principalInr: number,
    annualRatePercent: number,
    tenureMonths: number,
    studyPeriodMonths = 0,
    compoundDuringStudy = false
): EmiCalculationResult {
    const principal = Math.max(0, Number(principalInr) || 0);
    const rate = Math.max(0, Number(annualRatePercent) || 0);
    const n = Math.max(1, Math.round(Number(tenureMonths) || 1));
    const study = Math.max(0, Math.round(Number(studyPeriodMonths) || 0));

    const r = rate / 100 / 12;

    if (principal === 0) {
        return {
            principalInr: 0,
            effectivePrincipalInr: 0,
            annualRatePercent: rate,
            tenureMonths: n,
            studyPeriodMonths: study,
            compoundDuringStudy,
            monthlyEmiInr: 0,
            totalPayableInr: 0,
            totalInterestInr: 0,
        };
    }

    const effectivePrincipal =
        study > 0 && compoundDuringStudy && r > 0
            ? principal * Math.pow(1 + r, study)
            : principal;

    if (r === 0) {
        const monthly = Math.round(effectivePrincipal / n);
        return {
            principalInr: principal,
            effectivePrincipalInr: Math.round(effectivePrincipal),
            annualRatePercent: rate,
            tenureMonths: n,
            studyPeriodMonths: study,
            compoundDuringStudy,
            monthlyEmiInr: monthly,
            totalPayableInr: monthly * n,
            totalInterestInr: Math.max(0, monthly * n - principal),
        };
    }

    const factor = Math.pow(1 + r, n);
    const rawEmi = (effectivePrincipal * r * factor) / (factor - 1);
    const monthlyEmiInr = Math.round(rawEmi);
    const totalPayableInr = Math.round(rawEmi * n);
    const totalInterestInr = Math.max(0, totalPayableInr - principal);

    return {
        principalInr: principal,
        effectivePrincipalInr: Math.round(effectivePrincipal),
        annualRatePercent: rate,
        tenureMonths: n,
        studyPeriodMonths: study,
        compoundDuringStudy,
        monthlyEmiInr,
        totalPayableInr,
        totalInterestInr,
    };
}

const COUNTRY_ALIAS_GROUPS: string[][] = [
    ["usa", "us", "united states", "united states of america", "america"],
    ["uk", "united kingdom", "great britain", "britain", "england", "scotland", "wales"],
    ["canada", "can"],
    ["australia", "aus"],
    ["germany", "deutschland"],
    ["ireland", "republic of ireland"],
];

function countriesMatch(a: string, b: string): boolean {
    const na = a.trim().toLowerCase();
    const nb = b.trim().toLowerCase();
    if (!na || !nb) return true;
    if (na === nb) return true;
    for (const group of COUNTRY_ALIAS_GROUPS) {
        if (group.includes(na) && group.includes(nb)) return true;
    }
    return false;
}

export function searchCourses(
    filters: { country?: string; query?: string; maxBudgetInr?: number },
    courses: UniversityCourseRecord[] = []
): UniversityCourseRecord[] {
    const q = (filters.query || "").trim().toLowerCase();
    const country = (filters.country || "").trim().toLowerCase();
    const maxBudget = Number(filters.maxBudgetInr) || 0;

    return courses.filter((c) => {
        if (country && country !== "all" && !countriesMatch(c.country, country)) return false;
        if (maxBudget > 0 && c.tuitionInr + c.livingCostInr > maxBudget) return false;
        if (
            q &&
            !c.university.toLowerCase().includes(q) &&
            !c.course.toLowerCase().includes(q) &&
            !c.country.toLowerCase().includes(q)
        ) {
            return false;
        }
        return true;
    });
}

export function findScholarships(
    profile: Partial<StudentAiProfile>,
    scholarships: ScholarshipRecord[] = SAMPLE_SCHOLARSHIPS
): Array<ScholarshipRecord & { matchNote: string }> {
    const country = (profile.country || "").trim().toLowerCase();
    return scholarships
        .filter((s) => !country || country === "all" || s.country.toLowerCase() === "global" || s.country.toLowerCase() === country)
        .map((s) => ({
            ...s,
            matchNote: `Possible match based on ${profile.country || "your target"} destination (subject to official eligibility; never guaranteed).`,
        }));
}

export function matchLenders(
    gapInr: number,
    profile: Partial<StudentAiProfile>,
    rules: LenderRuleRecord[] = DEFAULT_LENDER_RULES
): Array<LenderRuleRecord & { fits: boolean; reason: string; estimatedEmi: EmiCalculationResult }> {
    const hasCollateral = Boolean(profile.hasCollateral);
    return rules.map((rule) => {
        const withinMax = gapInr <= rule.maxLoanInr;
        const fitsCollateral = hasCollateral || gapInr <= rule.collateralFreeLimitInr;
        const fits = gapInr > 0 && withinMax && fitsCollateral;
        let reason = "";
        if (gapInr <= 0) {
            reason = "No loan needed (funding gap is ₹0).";
        } else if (!withinMax) {
            reason = `Exceeds maximum limit of ₹${rule.maxLoanInr.toLocaleString("en-IN")}.`;
        } else if (!fitsCollateral) {
            reason = `Exceeds collateral-free cap of ₹${rule.collateralFreeLimitInr.toLocaleString("en-IN")} (collateral needed).`;
        } else {
            reason = `Fits within ${hasCollateral ? "secured" : "collateral-free"} limit (checked ${rule.dateChecked}).`;
        }

        const midRate = Number(((rule.rateMin + rule.rateMax) / 2).toFixed(2));
        const estimatedEmi = calculateEmi(
            gapInr,
            midRate,
            120,
            24,
            rule.interestMethod === "Compounded monthly during study"
        );

        return { ...rule, fits, reason, estimatedEmi };
    });
}

// ── Per-Student Local Persistence (Isolated by userId) ──────────────────────────

const storageKey = (userId: string, suffix: string) =>
    `ai_student_dashboard_${userId || "guest"}_${suffix}`;

export function getDefaultProfile(userId: string, fullName = ""): StudentAiProfile {
    return {
        userId,
        fullName,
        isUnder18: false,
        country: "",
        course: "",
        marks: "",
        marksScale: "CGPA (10)",
        intake: "Fall 2026",
        budgetInr: 0,
        familyContributionInr: 0,
        coApplicantIncomeInr: 0,
        hasCollateral: false,
        updatedAt: new Date().toISOString(),
    };
}

export function loadStudentDashboardState(userId: string, defaultName = "") {
    if (typeof window === "undefined") {
        return {
            profile: getDefaultProfile(userId, defaultName),
            shortlistIds: [] as string[],
            shortlistedCourses: [] as UniversityCourseRecord[],
            selectedScholarshipIds: [] as string[],
            consent: {
                granted: false,
                purpose: "Share profile and funding plan with selected lender partner",
                sharedWith: [] as string[],
                grantedAt: null,
                withdrawnAt: null,
            } as ConsentRecord,
        };
    }

    const safeParse = <T,>(key: string, fallback: T): T => {
        try {
            const raw = localStorage.getItem(key);
            return raw ? (JSON.parse(raw) as T) : fallback;
        } catch {
            return fallback;
        }
    };

    const profile = safeParse<StudentAiProfile>(
        storageKey(userId, "profile"),
        getDefaultProfile(userId, defaultName)
    );
    const shortlistIds = safeParse<string[]>(storageKey(userId, "shortlist"), []);
    const shortlistedCourses = safeParse<UniversityCourseRecord[]>(storageKey(userId, "shortlist_courses"), []);
    const selectedScholarshipIds = safeParse<string[]>(storageKey(userId, "scholarships"), []);
    const consent = safeParse<ConsentRecord>(storageKey(userId, "consent"), {
        granted: false,
        purpose: "Share profile and funding plan with selected lender partner",
        sharedWith: [],
        grantedAt: null,
        withdrawnAt: null,
    });

    return { profile, shortlistIds, shortlistedCourses, selectedScholarshipIds, consent };
}

export function saveStudentProfile(userId: string, profile: StudentAiProfile) {
    if (typeof window === "undefined") return;
    localStorage.setItem(storageKey(userId, "profile"), JSON.stringify({ ...profile, updatedAt: new Date().toISOString() }));
}

export function saveShortlistIds(userId: string, ids: string[]) {
    if (typeof window === "undefined") return;
    localStorage.setItem(storageKey(userId, "shortlist"), JSON.stringify(ids));
}

export function saveShortlistedCourses(userId: string, courses: UniversityCourseRecord[]) {
    if (typeof window === "undefined") return;
    localStorage.setItem(storageKey(userId, "shortlist_courses"), JSON.stringify(courses));
    localStorage.setItem(storageKey(userId, "shortlist"), JSON.stringify(courses.map((c) => c.id)));
}

export function saveSelectedScholarshipIds(userId: string, ids: string[]) {
    if (typeof window === "undefined") return;
    localStorage.setItem(storageKey(userId, "scholarships"), JSON.stringify(ids));
}

export function saveConsentRecord(userId: string, consent: ConsentRecord) {
    if (typeof window === "undefined") return;
    localStorage.setItem(storageKey(userId, "consent"), JSON.stringify(consent));
}

export function computeProfileCompletion(profile: StudentAiProfile): { percent: number; missing: string[] } {
    const checks: Array<{ label: string; ok: boolean }> = [
        { label: "Target Country", ok: Boolean(profile.country?.trim()) },
        { label: "Target Course", ok: Boolean(profile.course?.trim()) },
        { label: "Academic Marks", ok: Boolean(profile.marks?.trim()) },
        { label: "Target Intake", ok: Boolean(profile.intake?.trim()) },
        { label: "Estimated Total Budget", ok: Number(profile.budgetInr) > 0 },
        { label: "Family Contribution", ok: Number(profile.familyContributionInr) >= 0 && profile.budgetInr > 0 },
    ];
    const done = checks.filter((c) => c.ok).length;
    return {
        percent: Math.round((done / checks.length) * 100),
        missing: checks.filter((c) => !c.ok).map((c) => c.label),
    };
}
