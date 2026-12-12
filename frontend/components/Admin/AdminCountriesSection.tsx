"use client";

import { useState, useEffect, useMemo } from "react";
import { referenceApi } from "@/lib/api";

interface CountryItem {
    id: string;
    name: string;
    code: string;
    flag?: string;
    region?: string;
    popularForStudy?: boolean;
    isActive?: boolean;
    createdAt?: string;
}

const REGIONS = [
    "North America",
    "Europe",
    "Oceania",
    "Asia",
    "Middle East",
    "Latin America",
    "Africa",
    "Global"
];

const PRESET_FLAGS: Record<string, string> = {
    US: "🇺🇸",
    GB: "🇬🇧",
    CA: "🇨🇦",
    AU: "🇦🇺",
    DE: "🇩🇪",
    IE: "🇮🇪",
    NZ: "🇳🇿",
    FR: "🇫🇷",
    SG: "🇸🇬",
    JP: "🇯🇵",
    KR: "🇰🇷",
    IT: "🇮🇹",
    ES: "🇪🇸",
    AE: "🇦🇪",
    NL: "🇳🇱",
    SE: "🇸🇪",
    CH: "🇨🇭",
    IN: "🇮🇳",
};

const ISO_ALPHA2_CODES = [
    "AF", "AL", "DZ", "AD", "AO", "AG", "AR", "AM", "AU", "AT", "AZ", "BS", "BH", "BD", "BB", "BY", "BE", "BZ", "BJ", "BT",
    "BO", "BA", "BW", "BR", "BN", "BG", "BF", "BI", "CV", "KH", "CM", "CA", "CF", "TD", "CL", "CN", "CO", "KM", "CG", "CD",
    "CR", "CI", "HR", "CU", "CY", "CZ", "DK", "DJ", "DM", "DO", "EC", "EG", "SV", "GQ", "ER", "EE", "SZ", "ET", "FJ", "FI",
    "FR", "GA", "GM", "GE", "DE", "GH", "GR", "GD", "GT", "GN", "GW", "GY", "HT", "HN", "HK", "HU", "IS", "IN", "ID", "IR",
    "IQ", "IE", "IL", "IT", "JM", "JP", "JO", "KZ", "KE", "KI", "KP", "KR", "KW", "KG", "LA", "LV", "LB", "LS", "LR", "LY",
    "LI", "LT", "LU", "MO", "MG", "MW", "MY", "MV", "ML", "MT", "MH", "MR", "MU", "MX", "FM", "MD", "MC", "MN", "ME", "MA",
    "MZ", "MM", "NA", "NR", "NP", "NL", "NZ", "NI", "NE", "NG", "MK", "NO", "OM", "PK", "PW", "PS", "PA", "PG", "PY", "PE",
    "PH", "PL", "PT", "QA", "RO", "RU", "RW", "KN", "LC", "VC", "WS", "SM", "ST", "SA", "SN", "RS", "SC", "SL", "SG", "SK",
    "SI", "SB", "SO", "ZA", "SS", "ES", "LK", "SD", "SR", "SE", "CH", "SY", "TW", "TJ", "TZ", "TH", "TL", "TG", "TO", "TT",
    "TN", "TR", "TM", "TV", "UG", "UA", "AE", "GB", "US", "UY", "UZ", "VU", "VA", "VE", "VN", "YE", "ZM", "ZW"
];

function countryCodeToFlag(code: string): string {
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(clean)) return "🌐";
    return String.fromCodePoint(...Array.from(clean).map((c) => 127397 + c.charCodeAt(0)));
}

function CountryFlag({
    code,
    name,
    fallbackFlag,
    size = "lg",
}: {
    code?: string;
    name?: string;
    fallbackFlag?: string;
    size?: "sm" | "lg";
}) {
    const [imgError, setImgError] = useState(false);
    const iso = (code || "").trim().toUpperCase();
    const isIso = /^[A-Z]{2}$/.test(iso);

    if (isIso && !imgError) {
        const dims = size === "lg" ? "w-12 h-9" : "w-8 h-6";
        return (
            <img
                src={`https://flagcdn.com/w80/${iso.toLowerCase()}.png`}
                srcSet={`https://flagcdn.com/w160/${iso.toLowerCase()}.png 2x`}
                alt={name ? `${name} flag` : `${iso} flag`}
                onError={() => setImgError(true)}
                className={`${dims} rounded-lg object-cover border border-slate-200/80 shadow-2xs shrink-0 bg-slate-100`}
            />
        );
    }

    const box = size === "lg" ? "w-12 h-9 text-xl" : "w-8 h-6 text-base";
    return (
        <span className={`${box} rounded-lg bg-slate-50 border border-slate-200/80 flex items-center justify-center shrink-0 select-none shadow-2xs`}>
            {fallbackFlag || PRESET_FLAGS[iso] || "🌐"}
        </span>
    );
}

function getDefaultRegionForCode(code: string): string {
    const c = code.toUpperCase();
    if (["US", "CA", "MX"].includes(c)) return "North America";
    if (["AU", "NZ", "FJ", "PG", "WS", "TO", "VU", "SB", "KI", "FM", "MH", "NR", "PW"].includes(c)) return "Oceania";
    if (["AE", "SA", "QA", "KW", "BH", "OM", "JO", "LB", "IL", "IQ", "IR", "SY", "YE", "PS"].includes(c)) return "Middle East";
    if (["GB", "DE", "FR", "IE", "IT", "ES", "NL", "SE", "CH", "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "GR", "HU", "IS", "LV", "LI", "LT", "LU", "MT", "MD", "MC", "ME", "MK", "NO", "PL", "PT", "RO", "RU", "RS", "SK", "SI", "UA", "AL", "AD", "BY", "BA", "SM", "VA"].includes(c)) return "Europe";
    if (["IN", "SG", "JP", "KR", "CN", "HK", "TW", "MY", "TH", "VN", "ID", "PH", "BD", "PK", "LK", "NP", "BT", "MV", "MM", "KH", "LA", "BN", "MN", "KZ", "KG", "TJ", "TM", "UZ", "AZ", "AM", "GE", "AF", "KP", "TL"].includes(c)) return "Asia";
    if (["BR", "AR", "CL", "CO", "PE", "VE", "EC", "BO", "PY", "UY", "GY", "SR", "CR", "PA", "GT", "HN", "SV", "NI", "BZ", "CU", "DO", "HT", "JM", "TT", "BB", "BS", "AG", "DM", "GD", "KN", "LC", "VC"].includes(c)) return "Latin America";
    return "Africa";
}

export default function AdminCountriesSection() {
    const [countries, setCountries] = useState<CountryItem[]>([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");
    const [regionFilter, setRegionFilter] = useState("all");
    const [statusFilter, setStatusFilter] = useState("all");
    const [viewMode, setViewMode] = useState<"grid" | "table">("grid");

    // Modal state
    const [showModal, setShowModal] = useState(false);
    const [editingCountry, setEditingCountry] = useState<CountryItem | null>(null);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState("");

    // Form inputs
    const [name, setName] = useState("");
    const [code, setCode] = useState("");
    const [flag, setFlag] = useState("🌐");
    const [region, setRegion] = useState("Europe");
    const [popularForStudy, setPopularForStudy] = useState(true);
    const [isActive, setIsActive] = useState(true);
    const [countrySearchQuery, setCountrySearchQuery] = useState("");
    const [countryDropdownOpen, setCountryDropdownOpen] = useState(false);

    const allWorldCountries = useMemo(() => {
        let displayNames: Intl.DisplayNames | null = null;
        try {
            displayNames = new Intl.DisplayNames(["en"], { type: "region" });
        } catch { }
        return ISO_ALPHA2_CODES.map((iso) => {
            const label = displayNames?.of(iso) || iso;
            return {
                code: iso,
                name: label,
                flag: PRESET_FLAGS[iso] || countryCodeToFlag(iso),
                region: getDefaultRegionForCode(iso),
            };
        }).sort((a, b) => a.name.localeCompare(b.name));
    }, []);

    const handleSelectCountryName = (selectedName: string) => {
        setName(selectedName);
        const match = allWorldCountries.find((c) => c.name === selectedName);
        if (match) {
            setCode(match.code);
            setFlag(match.flag);
            setRegion(match.region);
        }
        setCountryDropdownOpen(false);
        setCountrySearchQuery("");
    };

    const filteredWorldCountries = useMemo(() => {
        const q = countrySearchQuery.trim().toLowerCase();
        if (!q) return allWorldCountries;
        return allWorldCountries.filter(
            (c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q)
        );
    }, [allWorldCountries, countrySearchQuery]);

    const loadCountries = async () => {
        setLoading(true);
        try {
            const res: any = await referenceApi.getCountries();
            if (res && res.data) {
                setCountries(res.data);
            }
        } catch (e) {
            console.error("Failed to fetch countries:", e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadCountries();
    }, []);

    const openAddModal = () => {
        setEditingCountry(null);
        setName("");
        setCode("");
        setFlag("🌐");
        setRegion("Europe");
        setPopularForStudy(true);
        setIsActive(true);
        setCountrySearchQuery("");
        setCountryDropdownOpen(false);
        setFormError("");
        setShowModal(true);
    };

    const openEditModal = (c: CountryItem) => {
        setEditingCountry(c);
        setName(c.name || "");
        setCode(c.code || "");
        setFlag(c.flag || PRESET_FLAGS[c.code?.toUpperCase()] || "🌐");
        setRegion(c.region || "Global");
        setPopularForStudy(c.popularForStudy ?? true);
        setIsActive(c.isActive ?? true);
        setCountrySearchQuery("");
        setCountryDropdownOpen(false);
        setFormError("");
        setShowModal(true);
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!name.trim()) {
            setFormError("Country name is required");
            return;
        }
        setSaving(true);
        setFormError("");

        const newId = editingCountry ? editingCountry.id : `cnt-${Date.now()}`;
        const payload: CountryItem = {
            id: newId,
            name: name.trim(),
            code: code.trim().toUpperCase() || name.trim().substring(0, 2).toUpperCase(),
            flag: flag.trim() || PRESET_FLAGS[code.trim().toUpperCase()] || "🌐",
            region,
            popularForStudy,
            isActive
        };

        // Optimistic UI state update (0ms UI latency)
        if (editingCountry) {
            setCountries(prev => prev.map(c => c.id === editingCountry.id ? payload : c));
        } else {
            setCountries(prev => [payload, ...prev.filter(c => c.id !== newId)]);
        }

        try {
            if (editingCountry) {
                await referenceApi.updateCountry(editingCountry.id, payload);
            } else {
                await referenceApi.createCountry(payload);
            }
            setShowModal(false);
            loadCountries();
        } catch (err: any) {
            console.error("Failed to save country:", err);
            loadCountries();
            setFormError(err?.message || "Failed to save country.");
        } finally {
            setSaving(false);
        }
    };

    const handleToggleActive = async (c: CountryItem) => {
        const updatedStatus = !(c.isActive ?? true);
        // Optimistic update
        setCountries(prev => prev.map(item => item.id === c.id ? { ...item, isActive: updatedStatus } : item));
        try {
            await referenceApi.updateCountry(c.id, { isActive: updatedStatus });
        } catch {
            loadCountries();
        }
    };

    const handleTogglePopular = async (c: CountryItem) => {
        const updatedPopular = !(c.popularForStudy ?? true);
        // Optimistic update
        setCountries(prev => prev.map(item => item.id === c.id ? { ...item, popularForStudy: updatedPopular } : item));
        try {
            await referenceApi.updateCountry(c.id, { popularForStudy: updatedPopular });
        } catch {
            loadCountries();
        }
    };

    const handleDelete = async (id: string, countryName: string) => {
        if (!confirm(`Are you sure you want to remove ${countryName} from education loan countries?`)) return;
        setCountries(prev => prev.filter(c => c.id !== id));
        try {
            await referenceApi.deleteCountry(id);
        } catch {
            loadCountries();
        }
    };

    // Auto update flag when code changes
    const handleCodeChange = (val: string) => {
        const upper = val.toUpperCase();
        setCode(upper);
        if (PRESET_FLAGS[upper]) {
            setFlag(PRESET_FLAGS[upper]);
        }
    };

    const filtered = countries.filter(c => {
        const matchesSearch = c.name.toLowerCase().includes(search.toLowerCase()) ||
            c.code?.toLowerCase().includes(search.toLowerCase()) ||
            c.region?.toLowerCase().includes(search.toLowerCase());
        const matchesRegion = regionFilter === "all" || c.region === regionFilter;
        const matchesStatus = statusFilter === "all" ? true :
            statusFilter === "active" ? c.isActive !== false :
                statusFilter === "popular" ? c.popularForStudy :
                    statusFilter === "inactive" ? c.isActive === false : true;
        return matchesSearch && matchesRegion && matchesStatus;
    });

    const activeCount = countries.filter(c => c.isActive !== false).length;
    const popularCount = countries.filter(c => c.popularForStudy).length;
    const regionCounts = useMemo(() => {
        const map: Record<string, number> = {};
        for (const c of countries) {
            const r = c.region || "Global";
            map[r] = (map[r] || 0) + 1;
        }
        return map;
    }, [countries]);

    return (
        <div className="space-y-6 font-sans max-w-[1400px] mx-auto animate-fade-in">
            {/* Executive Page Header */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-5">
                <div className="flex items-start gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-slate-900 text-white flex items-center justify-center shadow-sm shrink-0">
                        <span className="material-symbols-outlined text-[24px]">public</span>
                    </div>
                    <div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <h2 className="text-xl font-bold text-slate-900 tracking-tight">Study Destinations</h2>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                                Lending Markets
                            </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1 max-w-2xl leading-relaxed">
                            Configure eligible study abroad countries, regional groupings, and featured destination flags. Active countries are synced live to student loan applications and eligibility filters.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                    <button
                        type="button"
                        onClick={loadCountries}
                        disabled={loading}
                        className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                        title="Refresh destinations"
                    >
                        <span className={`material-symbols-outlined text-[16px] ${loading ? "animate-spin" : ""}`}>refresh</span>
                        Refresh
                    </button>
                    <button
                        type="button"
                        onClick={openAddModal}
                        className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-xs transition-all shadow-sm shadow-indigo-500/20 flex items-center gap-1.5 cursor-pointer border-0"
                    >
                        <span className="material-symbols-outlined text-[17px]">add_circle</span>
                        Add Destination
                    </button>
                </div>
            </div>

            {/* KPI Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200/90 p-5 rounded-2xl shadow-2xs flex items-center justify-between">
                    <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">Total Destinations</span>
                        <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{countries.length}</p>
                        <span className="text-[11px] text-slate-500 mt-0.5 block">Configured markets</span>
                    </div>
                    <div className="w-11 h-11 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                        <span className="material-symbols-outlined text-[22px]">globe</span>
                    </div>
                </div>

                <div className="bg-white border border-slate-200/90 p-5 rounded-2xl shadow-2xs flex items-center justify-between">
                    <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 block">Active in Forms</span>
                        <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{activeCount}</p>
                        <span className="text-[11px] text-emerald-600 font-medium mt-0.5 block">
                            {countries.length > 0 ? `${Math.round((activeCount / countries.length) * 100)}% live` : "0% live"}
                        </span>
                    </div>
                    <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center">
                        <span className="material-symbols-outlined text-[22px]">check_circle</span>
                    </div>
                </div>

                <div className="bg-white border border-slate-200/90 p-5 rounded-2xl shadow-2xs flex items-center justify-between">
                    <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 block">Featured / Popular</span>
                        <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">{popularCount}</p>
                        <span className="text-[11px] text-slate-500 mt-0.5 block">Prioritized in selectors</span>
                    </div>
                    <div className="w-11 h-11 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center">
                        <span className="material-symbols-outlined text-[22px]">star</span>
                    </div>
                </div>
            </div>

            {/* Search, Region Pills, Status Filter & View Mode */}
            <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-md">
                        <span className="material-symbols-outlined absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-[18px]">search</span>
                        <input
                            type="text"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Search by country name, ISO code, or region..."
                            className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15 transition-all"
                        />
                        {search && (
                            <button
                                type="button"
                                onClick={() => setSearch("")}
                                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[16px]">close</span>
                            </button>
                        )}
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        <select
                            value={statusFilter}
                            onChange={e => setStatusFilter(e.target.value)}
                            className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:border-indigo-500 cursor-pointer"
                        >
                            <option value="all">All Statuses</option>
                            <option value="active">Active (Visible)</option>
                            <option value="popular">Featured Only</option>
                            <option value="inactive">Disabled</option>
                        </select>

                        <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200">
                            <button
                                type="button"
                                onClick={() => setViewMode("grid")}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-all cursor-pointer ${viewMode === "grid" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-700"}`}
                                title="Grid View"
                            >
                                <span className="material-symbols-outlined text-[16px]">grid_view</span>
                                Grid
                            </button>
                            <button
                                type="button"
                                onClick={() => setViewMode("table")}
                                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-all cursor-pointer ${viewMode === "table" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-700"}`}
                                title="Table View"
                            >
                                <span className="material-symbols-outlined text-[16px]">table_rows</span>
                                Table
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* Destinations Content */}
            {loading ? (
                <div className="py-20 text-center text-xs font-semibold text-slate-500 bg-white rounded-2xl border border-slate-200">
                    <div className="w-8 h-8 border-2 border-slate-200 border-t-indigo-600 rounded-full animate-spin mx-auto mb-3" />
                    Loading study destinations...
                </div>
            ) : filtered.length === 0 ? (
                <div className="py-16 text-center bg-white rounded-2xl border border-dashed border-slate-200 p-6 space-y-3">
                    <span className="material-symbols-outlined text-4xl text-slate-300">public_off</span>
                    <p className="text-sm font-bold text-slate-700">No destinations match your current filters</p>
                    <p className="text-xs text-slate-500">Try clearing your search or add a new study destination.</p>
                    <div className="pt-1 flex items-center justify-center gap-2">
                        {(search || regionFilter !== "all" || statusFilter !== "all") && (
                            <button
                                type="button"
                                onClick={() => { setSearch(""); setRegionFilter("all"); setStatusFilter("all"); }}
                                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl border-0 cursor-pointer"
                            >
                                Reset Filters
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={openAddModal}
                            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-xl border-0 cursor-pointer shadow-sm"
                        >
                            + Add Destination
                        </button>
                    </div>
                </div>
            ) : viewMode === "grid" ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filtered.map(c => {
                        const active = c.isActive !== false;
                        return (
                            <div
                                key={c.id}
                                className={`p-5 rounded-2xl border transition-all space-y-4 bg-white relative group shadow-2xs ${!active ? "opacity-70 border-slate-200 bg-slate-50/70" : "border-slate-200/90 hover:border-indigo-300 hover:shadow-md"}`}
                            >
                                <div className="flex items-start justify-between gap-3">
                                    <div className="flex items-center gap-3.5 min-w-0">
                                        <CountryFlag code={c.code} name={c.name} fallbackFlag={c.flag} size="lg" />
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <h3 className="text-sm font-bold text-slate-900 truncate">{c.name}</h3>
                                                <span className={`w-2 h-2 rounded-full shrink-0 ${active ? "bg-emerald-500" : "bg-slate-300"}`} title={active ? "Active" : "Disabled"} />
                                            </div>
                                            <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 uppercase">
                                                    {c.code}
                                                </span>
                                                {c.region && (
                                                    <span className="text-[10px] font-semibold text-slate-600 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200/80">
                                                        {c.region}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-1 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => openEditModal(c)}
                                            className="w-8 h-8 rounded-lg hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 flex items-center justify-center transition-all border-0 bg-transparent cursor-pointer"
                                            title="Edit Destination"
                                        >
                                            <span className="material-symbols-outlined text-[18px]">edit</span>
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDelete(c.id, c.name)}
                                            className="w-8 h-8 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 flex items-center justify-center transition-all border-0 bg-transparent cursor-pointer"
                                            title="Delete Destination"
                                        >
                                            <span className="material-symbols-outlined text-[18px]">delete</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                                    <button
                                        type="button"
                                        onClick={() => handleTogglePopular(c)}
                                        className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-all border cursor-pointer flex items-center gap-1.5 ${c.popularForStudy
                                                ? "bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100/70"
                                                : "bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100"
                                            }`}
                                    >
                                        <span className="material-symbols-outlined text-[14px]">
                                            {c.popularForStudy ? "star" : "star_outline"}
                                        </span>
                                        {c.popularForStudy ? "Featured" : "Standard"}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => handleToggleActive(c)}
                                        className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold transition-all border cursor-pointer flex items-center gap-1.5 ${active
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100/70"
                                                : "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100/70"
                                            }`}
                                    >
                                        <span className="material-symbols-outlined text-[14px]">
                                            {active ? "check_circle" : "cancel"}
                                        </span>
                                        {active ? "Active in Form" : "Disabled"}
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                    <th className="py-3.5 px-5">Destination</th>
                                    <th className="py-3.5 px-4">ISO Code</th>
                                    <th className="py-3.5 px-4">Region</th>
                                    <th className="py-3.5 px-4">Priority</th>
                                    <th className="py-3.5 px-4">Form Visibility</th>
                                    <th className="py-3.5 px-5 text-right">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 text-xs">
                                {filtered.map(c => {
                                    const active = c.isActive !== false;
                                    return (
                                        <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                                            <td className="py-3.5 px-5">
                                                <div className="flex items-center gap-3">
                                                    <CountryFlag code={c.code} name={c.name} fallbackFlag={c.flag} size="sm" />
                                                    <span className="font-bold text-slate-900">{c.name}</span>
                                                </div>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 uppercase">
                                                    {c.code}
                                                </span>
                                            </td>
                                            <td className="py-3.5 px-4 text-slate-600 font-medium">{c.region || "Global"}</td>
                                            <td className="py-3.5 px-4">
                                                <button
                                                    type="button"
                                                    onClick={() => handleTogglePopular(c)}
                                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer inline-flex items-center gap-1 ${c.popularForStudy
                                                            ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                            : "bg-slate-50 text-slate-500 border-slate-200"
                                                        }`}
                                                >
                                                    <span className="material-symbols-outlined text-[13px]">{c.popularForStudy ? "star" : "star_outline"}</span>
                                                    {c.popularForStudy ? "Featured" : "Standard"}
                                                </button>
                                            </td>
                                            <td className="py-3.5 px-4">
                                                <button
                                                    type="button"
                                                    onClick={() => handleToggleActive(c)}
                                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer inline-flex items-center gap-1 ${active
                                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                            : "bg-rose-50 text-rose-700 border-rose-200"
                                                        }`}
                                                >
                                                    <span className="material-symbols-outlined text-[13px]">{active ? "check_circle" : "cancel"}</span>
                                                    {active ? "Active" : "Disabled"}
                                                </button>
                                            </td>
                                            <td className="py-3.5 px-5 text-right">
                                                <div className="inline-flex items-center gap-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => openEditModal(c)}
                                                        className="p-1.5 rounded-lg hover:bg-indigo-50 text-slate-400 hover:text-indigo-600 cursor-pointer"
                                                        title="Edit"
                                                    >
                                                        <span className="material-symbols-outlined text-[17px]">edit</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDelete(c.id, c.name)}
                                                        className="p-1.5 rounded-lg hover:bg-rose-50 text-slate-400 hover:text-rose-600 cursor-pointer"
                                                        title="Delete"
                                                    >
                                                        <span className="material-symbols-outlined text-[17px]">delete</span>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ADD / EDIT COUNTRY MODAL */}
            {showModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden relative font-sans">
                        {/* Modal Header */}
                        <div className="px-6 py-5 bg-gradient-to-r from-slate-900 to-indigo-950 text-white flex justify-between items-center">
                            <div>
                                <h3 className="text-lg font-extrabold tracking-tight">
                                    {editingCountry ? "Edit Study Destination" : "Add Education Loan Country"}
                                </h3>
                                <p className="text-xs text-slate-300 mt-0.5">Configured countries appear in student application forms</p>
                            </div>
                            <button
                                onClick={() => setShowModal(false)}
                                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center border-0 cursor-pointer transition-all"
                            >
                                <span className="material-symbols-outlined text-lg">close</span>
                            </button>
                        </div>

                        {/* Modal Form */}
                        <form onSubmit={handleSave} className="p-6 space-y-4">
                            {formError && (
                                <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-semibold text-rose-600 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-base">error</span>
                                    {formError}
                                </div>
                            )}

                            {/* Quick Add Presets */}
                            {!editingCountry && (
                                <div className="space-y-1.5 bg-slate-50 p-3 rounded-2xl border border-slate-100">
                                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 block">
                                        ⚡ Quick Preset Add
                                    </span>
                                    <div className="flex flex-wrap gap-1.5">
                                        {[
                                            { name: "France", code: "FR", flag: "🇫🇷", region: "Europe" },
                                            { name: "Singapore", code: "SG", flag: "🇸🇬", region: "Asia" },
                                            { name: "Japan", code: "JP", flag: "🇯🇵", region: "Asia" },
                                            { name: "UAE", code: "AE", flag: "🇦🇪", region: "Middle East" },
                                            { name: "Italy", code: "IT", flag: "🇮🇹", region: "Europe" },
                                            { name: "Spain", code: "ES", flag: "🇪🇸", region: "Europe" },
                                            { name: "Netherlands", code: "NL", flag: "🇳🇱", region: "Europe" },
                                            { name: "South Korea", code: "KR", flag: "🇰🇷", region: "Asia" },
                                        ].map(preset => (
                                            <button
                                                type="button"
                                                key={preset.code}
                                                onClick={() => {
                                                    setName(preset.name);
                                                    setCode(preset.code);
                                                    setFlag(preset.flag);
                                                    setRegion(preset.region);
                                                }}
                                                className="px-2.5 py-1 bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-lg text-xs font-bold text-slate-700 hover:text-indigo-600 transition-all cursor-pointer flex items-center gap-1"
                                            >
                                                <span>{preset.flag}</span>
                                                <span>{preset.name}</span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Country Name (Searchable Dropdown) */}
                            <div className="space-y-1 relative">
                                <label className="block text-xs font-black uppercase tracking-wider text-slate-500">
                                    Country Name <span className="text-rose-500">*</span>
                                </label>
                                <button
                                    type="button"
                                    onClick={() => setCountryDropdownOpen((o) => !o)}
                                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all flex items-center justify-between cursor-pointer"
                                >
                                    <span className="flex items-center gap-2 truncate">
                                        {name ? (
                                            <>
                                                <span className="text-base leading-none">{flag}</span>
                                                <span>{name}</span>
                                                {code && <span className="text-slate-400 font-mono">({code})</span>}
                                            </>
                                        ) : (
                                            <span className="text-slate-400">Select or search a country...</span>
                                        )}
                                    </span>
                                    <span className="material-symbols-outlined text-base text-slate-400">
                                        {countryDropdownOpen ? "expand_less" : "expand_more"}
                                    </span>
                                </button>

                                {countryDropdownOpen && (
                                    <div className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                                        <div className="p-2 border-b border-slate-100 bg-slate-50">
                                            <div className="relative">
                                                <span className="material-symbols-outlined text-sm text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2">
                                                    search
                                                </span>
                                                <input
                                                    type="text"
                                                    autoFocus
                                                    value={countrySearchQuery}
                                                    onChange={(e) => setCountrySearchQuery(e.target.value)}
                                                    placeholder="Search country name or code..."
                                                    className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-indigo-500"
                                                />
                                            </div>
                                        </div>
                                        <div className="max-h-52 overflow-y-auto divide-y divide-slate-50">
                                            {filteredWorldCountries.length === 0 ? (
                                                <div className="px-4 py-3 text-xs text-slate-400 text-center">
                                                    No matching country found.
                                                </div>
                                            ) : (
                                                filteredWorldCountries.map((c) => {
                                                    const isSelected = name === c.name;
                                                    return (
                                                        <button
                                                            key={c.code}
                                                            type="button"
                                                            onClick={() => handleSelectCountryName(c.name)}
                                                            className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-indigo-50/70 transition-colors cursor-pointer ${
                                                                isSelected ? "bg-indigo-50 text-indigo-700 font-bold" : "text-slate-700 font-medium"
                                                            }`}
                                                        >
                                                            <span className="flex items-center gap-2 truncate">
                                                                <span className="text-base leading-none">{c.flag}</span>
                                                                <span className="truncate">{c.name}</span>
                                                                <span className="text-[11px] font-mono text-slate-400">({c.code})</span>
                                                            </span>
                                                            {isSelected && (
                                                                <span className="material-symbols-outlined text-sm text-indigo-600">check</span>
                                                            )}
                                                        </button>
                                                    );
                                                })
                                            )}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Country Code & Flag */}
                            <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                    <label className="block text-xs font-black uppercase tracking-wider text-slate-500">
                                        Country Code (2 Letters)
                                    </label>
                                    <input
                                        type="text"
                                        maxLength={3}
                                        value={code}
                                        onChange={e => handleCodeChange(e.target.value)}
                                        placeholder="e.g. FR, SG, JP"
                                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 uppercase focus:outline-none focus:border-indigo-500 focus:bg-white transition-all font-mono"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="block text-xs font-black uppercase tracking-wider text-slate-500">
                                        Flag Emoji / Symbol
                                    </label>
                                    <input
                                        type="text"
                                        value={flag}
                                        onChange={e => setFlag(e.target.value)}
                                        placeholder="e.g. 🇫🇷, 🇸🇬, 🌐"
                                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all text-center text-lg"
                                    />
                                </div>
                            </div>

                            {/* Region */}
                            <div className="space-y-1">
                                <label className="block text-xs font-black uppercase tracking-wider text-slate-500">
                                    Geographic Region
                                </label>
                                <select
                                    value={region}
                                    onChange={e => setRegion(e.target.value)}
                                    className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:border-indigo-500 focus:bg-white transition-all"
                                >
                                    {REGIONS.map(r => (
                                        <option key={r} value={r}>{r}</option>
                                    ))}
                                </select>
                            </div>

                            {/* Options Checkboxes */}
                            <div className="pt-2 space-y-3 border-t border-slate-100">
                                <label className="flex items-center gap-3 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={popularForStudy}
                                        onChange={e => setPopularForStudy(e.target.checked)}
                                        className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500"
                                    />
                                    <span className="text-xs font-bold text-slate-700">Mark as Popular Study Destination</span>
                                </label>

                                <label className="flex items-center gap-3 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={isActive}
                                        onChange={e => setIsActive(e.target.checked)}
                                        className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                                    />
                                    <span className="text-xs font-bold text-slate-700">Enable in Student Apply Loan Form</span>
                                </label>
                            </div>

                            {/* Modal Actions */}
                            <div className="pt-4 flex justify-end gap-3 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setShowModal(false)}
                                    className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border-0 cursor-pointer transition-all"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={saving}
                                    className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl uppercase tracking-wider border-0 cursor-pointer shadow-md transition-all flex items-center gap-2 disabled:opacity-50"
                                >
                                    {saving ? (
                                        <>
                                            <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                            Saving...
                                        </>
                                    ) : (
                                        editingCountry ? "Update Country" : "Add Country"
                                    )}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
