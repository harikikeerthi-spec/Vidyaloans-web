"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/AuthContext";
import { useRouter } from "next/navigation";
import DatePicker from "@/components/DatePicker";
import { getAllCountries } from "@/lib/countriesData";
import { applicationApi, authApi, aiApi, referenceApi } from "@/lib/api";
import { isPhoneValid } from "@/lib/validation";
import FastAiUniversityInput from "@/components/FastAiUniversityInput";

const banks = [
    { id: "idfc", name: "IDFC First Bank", rate: "10.5 - 12.5%" },
    { id: "hdfc", name: "HDFC Credila", rate: "10.75 - 12.5%" },
    { id: "auxilo", name: "Auxilo Finserve", rate: "11.25 - 13.5%" },
    { id: "avanse", name: "Avanse Financial", rate: "10.99 - 13.0%" },
    { id: "poonawalla", name: "Poonawalla Fincorp", rate: "11.5 - 14.5%" },
];

const loanTypes = ["Undergraduate Abroad", "Postgraduate Abroad", "Doctoral/PhD Abroad", "Professional Course"];
const courses = ["B.Tech/B.E.", "MBA/PGDM", "MS/M.Tech", "MBBS/Medicine", "Law", "Architecture", "Arts & Humanities", "Other"];
const popularCountries = ["USA", "UK", "Canada", "Australia", "Germany", "Ireland", "New Zealand", "Other"];
const allCountries = getAllCountries();

const formatIndianCurrency = (val: string, maxDigits?: number): string => {
    let clean = val.replace(/\D/g, "");
    if (maxDigits && clean.length > maxDigits) {
        clean = clean.slice(0, maxDigits);
    }
    // Cap typed loan amount at ₹1.5 Cr (1,50,00,000)
    if (clean && Number(clean) > 15000000) {
        clean = "15000000";
    }
    if (!clean) return "";
    const num = parseInt(clean, 10);
    if (isNaN(num)) return "";
    return new Intl.NumberFormat("en-IN").format(num);
};

const convertNumberToWords = (numStr: string): string => {
    const clean = numStr.replace(/\D/g, "");
    if (!clean) return "";
    const num = parseInt(clean, 10);
    if (isNaN(num) || num === 0) return "";

    const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

    const convertLessThanThousand = (n: number): string => {
        if (n < 20) return ones[n];
        const hundred = Math.floor(n / 100);
        const rem = n % 100;
        let s = "";
        if (hundred > 0) {
            s += ones[hundred] + " Hundred";
            if (rem > 0) s += " ";
        }
        if (rem < 20) {
            s += ones[rem];
        } else {
            s += tens[Math.floor(rem / 10)];
            if (rem % 10 > 0) s += " " + ones[rem % 10];
        }
        return s;
    };

    let result = "";
    let temp = num;

    if (Math.floor(temp / 10000000) > 0) {
        result += convertLessThanThousand(Math.floor(temp / 10000000)) + " Crore" + (Math.floor(temp / 10000000) > 1 ? "s" : "") + " ";
        temp %= 10000000;
    }
    if (Math.floor(temp / 100000) > 0) {
        result += convertLessThanThousand(Math.floor(temp / 100000)) + " Lakh" + (Math.floor(temp / 100000) > 1 ? "s" : "") + " ";
        temp %= 100000;
    }
    if (Math.floor(temp / 1000) > 0) {
        result += convertLessThanThousand(Math.floor(temp / 1000)) + " Thousand ";
        temp %= 1000;
    }
    if (temp > 0) {
        result += convertLessThanThousand(temp);
    }
    return result.trim();
};

export default function ApplyLoanPage() {
    const { isAuthenticated, user, refreshUser, login } = useAuth();
    const router = useRouter();
    const [step, setStep] = useState(1);
    const [formData, setFormData] = useState({
        bank: "",
        loanType: "",
        amount: "40,00,000",
        courseType: "",
        country: "",
        otherCountry: "",
        university: "",
        coApplicant: "",
        otherRelation: "",
        coApplicantName: "",
        coApplicantPhone: "",
        coApplicantEmail: "",
        income: "",
        collateral: "no",
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        dateOfBirth: "",
        address: "",
        pincode: "",
        notes: "",
        admissionStatus: "waiting", // confirmed, conditional, waiting
    });
    const [submitting, setSubmitting] = useState(false);
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState("");
    const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
    const [profileLoaded, setProfileLoaded] = useState(false);
    const [validatingUniversity, setValidatingUniversity] = useState(false);
    const [countryOptions, setCountryOptions] = useState<string[]>(popularCountries);

    const [existingApp, setExistingApp] = useState<any>(null);
    const [checkingExisting, setCheckingExisting] = useState<boolean>(true);
    const [submittedApp, setSubmittedApp] = useState<any>(null);

    // Load dynamic study destination countries from backend (configured by Admin)
    useEffect(() => {
        referenceApi.getCountries()
            .then((res: any) => {
                if (res && res.success && Array.isArray(res.data) && res.data.length > 0) {
                    const activeNames: string[] = res.data
                        .filter((c: any) => c.isActive !== false && c.name)
                        .map((c: any) => c.name.trim());
                    if (activeNames.length > 0) {
                        const uniqueNames = Array.from(new Set(activeNames));
                        const filtered = uniqueNames.filter((n: string) => n !== "Other");
                        setCountryOptions([...filtered, "Other"]);
                    }
                }
            })
            .catch((err) => console.error("Failed to fetch reference countries:", err));
    }, []);

    // Check if the authenticated user already has an active loan application
    useEffect(() => {
        if (isAuthenticated && user?.id) {
            setCheckingExisting(true);
            authApi.getDashboardData(user.id)
                .then((res: any) => {
                    if (res?.success && Array.isArray(res?.data?.applications)) {
                        const active = res.data.applications.find((app: any) => {
                            const status = (app.status || '').toLowerCase();
                            return status !== 'rejected' && status !== 'cancelled';
                        });
                        if (active) {
                            setExistingApp(active);
                        }
                    }
                })
                .catch((err) => console.error("Error checking existing application:", err))
                .finally(() => setCheckingExisting(false));
        } else {
            setCheckingExisting(false);
        }
    }, [isAuthenticated, user?.id]);

    // Autosave application draft to localStorage & sessionStorage as applicant types
    useEffect(() => {
        if (typeof window !== "undefined" && !submitted) {
            try {
                const draft = { formData, step, updatedAt: Date.now() };
                localStorage.setItem("loan_application_draft", JSON.stringify(draft));
                sessionStorage.setItem("pending_loan_application", JSON.stringify(draft));
            } catch {
                // ignore storage quota issues
            }
        }
    }, [formData, step, submitted]);

    // Pre-fill personal info from user profile, saved drafts, and URL params
    useEffect(() => {
        if (typeof window !== "undefined") {
            const params = new URLSearchParams(window.location.search);
            const uni = params.get("university");
            const country = params.get("country");
            const bankParam = params.get("bank");
            const amountParam = params.get("amount");

            let selectedBank = "";
            if (bankParam) {
                const normBank = bankParam.toLowerCase().trim();
                if (normBank.includes("credila") || normBank.includes("hdfc")) {
                    selectedBank = "hdfc";
                } else if (normBank.includes("idfc")) {
                    selectedBank = "idfc";
                } else if (normBank.includes("auxilo")) {
                    selectedBank = "auxilo";
                } else if (normBank.includes("avanse")) {
                    selectedBank = "avanse";
                } else if (normBank.includes("poonawalla")) {
                    selectedBank = "poonawalla";
                } else if (banks.some(b => b.id === normBank)) {
                    selectedBank = normBank;
                }
            }

            // Look for saved application data in localStorage / sessionStorage
            let savedDraftData: any = null;
            let savedDraftStep: number | null = null;
            try {
                const savedData = localStorage.getItem("loan_application_draft") || sessionStorage.getItem("pending_loan_application");
                if (savedData) {
                    const parsed = JSON.parse(savedData);
                    if (parsed.formData) savedDraftData = parsed.formData;
                    if (parsed.step) savedDraftStep = parsed.step;
                }
            } catch (e) {
                console.error("Failed to parse saved application draft:", e);
            }

            if (savedDraftData) {
                setFormData(prev => ({
                    ...prev,
                    ...savedDraftData,
                    // If URL explicitly provides bank or uni, preserve that intent
                    ...(selectedBank ? { bank: selectedBank } : {}),
                    ...(uni ? { university: uni } : {}),
                    ...(country ? { country } : {}),
                    ...(amountParam ? { amount: formatIndianCurrency(amountParam) } : {})
                }));
                if (savedDraftStep && savedDraftStep >= 1 && savedDraftStep <= 3) {
                    setStep(savedDraftStep);
                }
            }

            if (uni || country || selectedBank || amountParam || (user && !profileLoaded)) {
                const queryOrUserCountry = country || user?.studyDestination || "";
                const isPredefined = ["USA", "UK", "Canada", "Australia", "Germany", "Ireland", "New Zealand"].includes(queryOrUserCountry);

                setFormData((prev) => {
                    const finalCountry = prev.country || (queryOrUserCountry ? (isPredefined ? queryOrUserCountry : "Other") : "");
                    const finalOtherCountry = prev.otherCountry || (queryOrUserCountry && !isPredefined ? queryOrUserCountry : "");
                    return {
                        ...prev,
                        university: prev.university || uni || "",
                        country: finalCountry,
                        otherCountry: finalOtherCountry,
                        bank: selectedBank || prev.bank || "",
                        amount: prev.amount || (amountParam ? formatIndianCurrency(amountParam) : "40,00,000"),
                        firstName: prev.firstName || user?.firstName || "",
                        lastName: prev.lastName || user?.lastName || "",
                        email: prev.email || user?.email || "",
                        phone: prev.phone || (user?.phoneNumber || user?.mobile || "").replace(/^\+91\s*/, "").replace(/\D/g, "").slice(0, 10) || "",
                        // Support both DD-MM-YYYY (from DatePicker / backend) and fallback fields
                        dateOfBirth: prev.dateOfBirth || user?.dateOfBirth || "",
                        pincode: prev.pincode || user?.pincode || "",
                        coApplicantName: prev.coApplicantName || user?.coApplicantName || user?.coApplicant?.name || user?.family?.fatherName || user?.family?.motherName || "",
                        coApplicantPhone: prev.coApplicantPhone || user?.coApplicantPhone || user?.coApplicant?.mobile || user?.coApplicant?.phone || user?.family?.fatherPhone || user?.family?.motherPhone || "",
                        coApplicantEmail: prev.coApplicantEmail || user?.coApplicantEmail || user?.coApplicant?.email || user?.family?.fatherEmail || user?.family?.motherEmail || "",
                        coApplicant: prev.coApplicant || user?.coApplicantRelation || user?.coApplicant?.relation || "",
                    };
                });
                // Only mark profile as loaded once we have the DOB from the user object.
                // This ensures that if refreshUser() resolves after the first render, the
                // DOB (and other async-loaded fields) still get pre-filled correctly.
                if (user && user.dateOfBirth) setProfileLoaded(true);
                else if (user && !user.dateOfBirth) {
                    // User loaded but DOB not yet available — keep profileLoaded false
                    // so we retry when user object updates with DOB from refreshUser()
                }
            }
        }
    }, [user, profileLoaded]);

    const update = (field: string, value: string) => {
        setFormData((prev) => ({ ...prev, [field]: value }));
        // Clear error for that field when user types
        if (stepErrors[field]) {
            setStepErrors((prev) => {
                const copy = { ...prev };
                delete copy[field];
                return copy;
            });
        }
    };

    const amountLakhs = (() => {
        if (!formData.amount) return 40;
        const cleanNum = Number(formData.amount.replace(/[^0-9]/g, ""));
        return Math.round(cleanNum / 100000);
    })();

    const formatAmountDisplay = (amountStr: string) => {
        if (!amountStr) return "₹0";
        const clean = amountStr.replace(/,/g, "");
        const cleanNum = Number(clean);
        if (isNaN(cleanNum) || cleanNum === 0) return "₹0";

        return `₹${cleanNum.toLocaleString("en-IN")}`;
    };

    const handleSliderChange = (lakhs: number) => {
        const rupees = lakhs * 100000;
        const formatted = formatIndianCurrency(rupees.toString());
        update("amount", formatted);
    };

    const isGenericUniversityInput = (university: string): boolean => {
        const normalized = (university || "").toLowerCase().trim();
        if (!normalized) return true;

        const genericWords = new Set([
            'university', 'universities', 'college', 'colleges', 'school', 'schools',
            'academy', 'academies', 'institute', 'institutes', 'institution', 'institutions',
            'polytechnic', 'polytechnics', 'hochschule', 'fachhochschule', 'campus',
            'education', 'educational', 'studies', 'study', 'center', 'centre',
            'of', 'and', '&', 'the', 'a', 'an', 'in', 'for', 'my', 'your', 'our', 'higher', 'degree'
        ]);

        const words = normalized.replace(/[\/\\.,\-_&()]/g, ' ').split(/\s+/).filter(Boolean);
        if (words.length === 0) return true;

        return words.every(word => genericWords.has(word));
    };

    const scrollToFirstError = (errors: Record<string, string>) => {
        setTimeout(() => {
            const fieldOrder = [
                "loanType", "country", "otherCountry", "university", "amount", "admissionStatus",
                "firstName", "lastName", "email", "phone", "dateOfBirth", "pincode", "address",
                "coApplicant", "otherRelation", "coApplicantName", "coApplicantPhone", "coApplicantEmail", "income"
            ];
            for (const key of fieldOrder) {
                if (errors[key]) {
                    const el = document.getElementById(`apply-${key}`) || document.querySelector(`[name="${key}"]`);
                    if (el) {
                        el.scrollIntoView({ behavior: "smooth", block: "center" });
                        (el as HTMLElement).focus?.();
                        return;
                    }
                }
            }
            const summaryEl = document.getElementById("apply-step-errors-summary");
            if (summaryEl) {
                summaryEl.scrollIntoView({ behavior: "smooth", block: "center" });
            }
        }, 80);
    };

    const validateStep1 = async (): Promise<boolean> => {
        const errors: Record<string, string> = {};
        if (!formData.loanType) errors.loanType = "Please select a field of study";
        if (!formData.country) {
            errors.country = "Please select destination country";
        } else if (formData.country === "Other" && (!formData.otherCountry || !formData.otherCountry.trim())) {
            errors.otherCountry = "Please specify the destination country";
        }
        if (!formData.university.trim()) {
            errors.university = "Please enter your university";
        } else if (isGenericUniversityInput(formData.university)) {
            errors.university = "Please enter a specific university name (e.g. Harvard University or Technical University of Munich), not generic words like 'university' or 'college'.";
        } else if (/\d/.test(formData.university)) {
            errors.university = "University name cannot contain numbers";
        }
        const cleanAmount = formData.amount.replace(/,/g, "");
        const numAmount = Number(cleanAmount);
        if (!cleanAmount || isNaN(numAmount) || numAmount <= 0) {
            errors.amount = "Please enter a valid loan amount";
        } else if (numAmount < 100000) {
            errors.amount = "Minimum loan amount is ₹1,00,000 (1 Lakh)";
        } else if (numAmount > 15000000) {
            errors.amount = "Maximum loan amount cannot exceed ₹1,50,00,000 (1.5 Crore)";
        }

        if (Object.keys(errors).length === 0) {
            const selectedCountry = formData.country === "Other" ? formData.otherCountry : formData.country;
            setValidatingUniversity(true);
            try {
                const res = await aiApi.validateUniversityCountry(formData.university, selectedCountry) as any;
                if (res && res.success && !res.valid) {
                    let errMsg = res.message || `This university does not seem to be located in ${selectedCountry}.`;
                    if (res.correctedCountry) {
                        errMsg = `This university (${formData.university}) is located in ${res.correctedCountry}, not ${selectedCountry}. Please select a university in ${selectedCountry} or update your destination country.`;
                    }
                    errors.university = errMsg;
                }
            } catch (err) {
                console.error("AI university verification failed", err);
            } finally {
                setValidatingUniversity(false);
            }
        }

        setStepErrors(errors);
        if (Object.keys(errors).length > 0) {
            scrollToFirstError(errors);
            return false;
        }
        return true;
    };

    const [resolvingPincode, setResolvingPincode] = useState(false);
    const [lastAutoAddress, setLastAutoAddress] = useState("");
    const [pincodeSuggestion, setPincodeSuggestion] = useState<string | null>(null);

    const resolvePincode = async (pin: string) => {
        if (!pin || pin.length !== 6) return;
        setResolvingPincode(true);
        try {
            // Race fast Indian Postal API with timeout fallback
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 3000);

            const res = await fetch(`https://api.postalpincode.in/pincode/${pin}`, { signal: controller.signal });
            clearTimeout(timeoutId);
            const data = await res.json();

            if (data && data[0] && data[0].Status === "Success" && data[0].PostOffice && data[0].PostOffice.length > 0) {
                const poList = data[0].PostOffice;
                // Pick primary Post Office / area name
                const primaryPO = poList[0];
                const areaName = primaryPO.Name !== primaryPO.District ? primaryPO.Name : "";
                const district = primaryPO.District || primaryPO.Taluk || "";
                const state = primaryPO.State || "";

                // Construct clear, accurate residential location format
                const locationComponents = [areaName, district, state].filter(Boolean);
                const locationStr = Array.from(new Set(locationComponents)).join(", ");

                if (locationStr) {
                    setPincodeSuggestion(locationStr);
                    // Suggest, don't overwrite: only set if user hasn't typed an address or it was previous auto address
                    setFormData(prev => {
                        if (!prev.address.trim() || prev.address === lastAutoAddress) {
                            setLastAutoAddress(locationStr);
                            return { ...prev, address: locationStr };
                        }
                        // User already typed an address: KEEP their typed address
                        return prev;
                    });
                }
            }
        } catch (e: any) {
            if (e.name !== 'AbortError') {
                console.error("Failed to resolve pincode details:", e);
            }
        } finally {
            setResolvingPincode(false);
        }
    };

    const validateStep2 = (): boolean => {
        const errors: Record<string, string> = {};
        const cleanFirst = formData.firstName.trim();
        if (!cleanFirst) {
            errors.firstName = "First name is required";
        } else if (cleanFirst.length < 2) {
            errors.firstName = "First name must be at least 2 characters";
        } else if (!/^[A-Za-z\s.-]+$/.test(cleanFirst)) {
            errors.firstName = "First name must only contain letters, spaces, dots, or hyphens";
        }

        const cleanLast = formData.lastName.trim();
        if (!cleanLast) {
            errors.lastName = "Last name is required";
        } else if (!/^[A-Za-z\s.-]+$/.test(cleanLast)) {
            errors.lastName = "Last name must only contain letters, spaces, dots, or hyphens";
        }

        if (!formData.email.trim()) {
            errors.email = "Email is required";
        } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
            errors.email = "Please enter a valid email";
        }

        const appPhone = formData.phone.trim().replace(/^\+91\s*/, "").replace(/\D/g, "");
        if (!appPhone) {
            errors.phone = "Phone number is required";
        } else if (appPhone.length !== 10) {
            errors.phone = "Phone number must be 10 digits";
        } else if (appPhone[0] < '6') {
            errors.phone = "Phone number must start with 6, 7, 8, or 9";
        } else if (!isPhoneValid(appPhone)) {
            errors.phone = "This phone number is not realistic";
        }

        // Age validation: applicant must be 18–40 years old
        if (!formData.dateOfBirth) {
            errors.dateOfBirth = "Date of birth is required";
        } else {
            const [dd, mm, yyyy] = formData.dateOfBirth.split("-").map(Number);
            const dob = new Date(yyyy, mm - 1, dd);
            const today = new Date();
            const ageMs = today.getTime() - dob.getTime();
            const age = new Date(ageMs).getUTCFullYear() - 1970;
            if (age < 18) errors.dateOfBirth = "You must be at least 18 years old to apply";
            else if (age > 40) errors.dateOfBirth = "Applicants above 40 years are not eligible for this loan";
        }

        if (!formData.pincode.trim()) {
            errors.pincode = "Pincode is required";
        } else if (formData.pincode.length !== 6) {
            errors.pincode = "Pincode must be exactly 6 digits";
        }

        if (!formData.address.trim()) {
            errors.address = "Residential address is required";
        }

        if (!formData.coApplicant) errors.coApplicant = "Please select co-applicant type";
        if (formData.coApplicant === "other" && !formData.otherRelation) {
            errors.otherRelation = "Please select other relation type";
        }
        const applicantFullName = `${formData.firstName || ""} ${formData.lastName || ""}`.trim().toLowerCase().replace(/\s+/g, " ");
        const applicantPhone = (formData.phone || "").replace(/\D/g, "").slice(-10);
        const applicantEmail = (formData.email || "").trim().toLowerCase();

        if (formData.coApplicant && formData.coApplicant !== "none") {
            const coName = formData.coApplicantName.trim();
            if (!coName) {
                errors.coApplicantName = "Co-applicant full name is required";
            } else if (coName.length < 2) {
                errors.coApplicantName = "Co-applicant name must be at least 2 characters";
            } else if (!/^[A-Za-z\s.-]+$/.test(coName)) {
                errors.coApplicantName = "Co-applicant name must only contain letters, spaces, dots, or hyphens";
            } else if (applicantFullName && coName.toLowerCase().replace(/\s+/g, " ") === applicantFullName) {
                errors.coApplicantName = "Co-applicant name cannot be the same as the applicant's name";
            }

            const coPhone = formData.coApplicantPhone.trim();
            if (!coPhone) {
                errors.coApplicantPhone = "Co-applicant phone number is required";
            } else if (coPhone.length !== 10) {
                errors.coApplicantPhone = "Phone number must be 10 digits";
            } else if (coPhone[0] < '6') {
                errors.coApplicantPhone = "Phone number must start with 6, 7, 8, or 9";
            } else if (!isPhoneValid(coPhone)) {
                errors.coApplicantPhone = "This phone number is not realistic";
            } else if (applicantPhone && coPhone.replace(/\D/g, "").slice(-10) === applicantPhone) {
                errors.coApplicantPhone = "Co-applicant phone number cannot be the same as the applicant's phone number";
            }

            const coEmail = formData.coApplicantEmail.trim().toLowerCase();
            if (!coEmail) {
                errors.coApplicantEmail = "Co-applicant email address is required";
            } else if (coEmail.length > 100) {
                errors.coApplicantEmail = "Email must not exceed 100 characters";
            } else if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(coEmail)) {
                errors.coApplicantEmail = "Please enter a valid email address (e.g., name@gmail.com)";
            } else if (applicantEmail && coEmail === applicantEmail) {
                errors.coApplicantEmail = "Co-applicant email cannot be the same as the applicant's email address";
            }

            const cleanIncome = formData.income.replace(/,/g, "");
            const parsedIncome = cleanIncome ? Number(cleanIncome) : 0;
            if (!cleanIncome || parsedIncome <= 0) {
                errors.income = "Please enter co-applicant annual income";
            } else if (parsedIncome < 120000) {
                errors.income = "Co-applicant annual income must be at least ₹1,20,000 (₹1.2 Lakhs/year)";
            } else {
                const requestedAmount = Number(formData.amount.replace(/,/g, "")) || 0;
                if (requestedAmount >= 2000000 && parsedIncome < 150000) {
                    errors.income = `For a ₹${Math.round(requestedAmount / 100000)} Lakh loan, co-applicant annual income must be at least ₹1.5 Lakhs`;
                }
            }
        }

        setStepErrors(errors);
        if (Object.keys(errors).length > 0) {
            scrollToFirstError(errors);
            return false;
        }
        return true;
    };

    const next = async () => {
        if (step === 1) {
            const isValid = await validateStep1();
            if (!isValid) return;
        }
        if (step === 2 && !validateStep2()) return;
        setStep((s) => s + 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const back = () => {
        setStep((s) => s - 1);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const handleSubmit = async () => {
        if (existingApp) {
            setError("Only 1 active loan application is allowed per student. You already have an active loan application.");
            return;
        }
        setSubmitting(true);
        setError("");
        try {
            const userId = user?.id || undefined;
            const bankName = banks.find(b => b.id === formData.bank)?.name || formData.bank || "Any Bank";
            const cleanAmount = formData.amount.replace(/,/g, "");
            const cleanIncome = formData.income ? formData.income.replace(/,/g, "") : "";

            const parsedIncome = cleanIncome ? parseFloat(cleanIncome) : undefined;

            const rel = formData.coApplicant === "other" ? formData.otherRelation : formData.coApplicant;
            const capitalizedRelation = rel ? rel.charAt(0).toUpperCase() + rel.slice(1) : "";
            const finalCoAppName = formData.coApplicantName.trim() || capitalizedRelation || null;

            const res: any = await applicationApi.create({
                ...formData,
                hasCoApplicant: !!formData.coApplicant && formData.coApplicant !== "none",
                coApplicantName: finalCoAppName,
                coApplicantRelation: rel || null,
                coApplicantPhone: formData.coApplicantPhone.trim() || null,
                coApplicantEmail: formData.coApplicantEmail.trim() || null,
                coApplicantIncome: isNaN(parsedIncome as number) ? undefined : parsedIncome,
                coApplicant: rel || null,
                country: formData.country === "Other" ? formData.otherCountry : formData.country,
                userId,
                bank: bankName,
                amount: parseFloat(cleanAmount),
                income: isNaN(parsedIncome as number) ? undefined : parsedIncome,
            });

            if (res && res.success === false) {
                setError(res.message || "Failed to submit loan application");
                return;
            }

            const effectiveUser = res?.user || user;
            const effectiveUserId = effectiveUser?.id || userId;

            // Save created application details for the success screen
            if (res?.application) {
                setSubmittedApp(res.application);
            }

            if (isAuthenticated && user?.email) {
                // Sync personal details to main user profile if authenticated
                try {
                    await authApi.updateDetails(user.email, {
                        firstName: formData.firstName,
                        lastName: formData.lastName,
                        phoneNumber: formData.phone,
                        dateOfBirth: formData.dateOfBirth, // Custom DatePicker already returns DD-MM-YYYY
                        pincode: formData.pincode,
                        targetUniversity: formData.university,
                        studyDestination: formData.country === "Other" ? formData.otherCountry : formData.country,
                        coApplicantName: finalCoAppName || undefined,
                        coApplicantPhone: formData.coApplicantPhone,
                        coApplicantEmail: formData.coApplicantEmail,
                        coApplicantRelation: rel,
                        coApplicantIncome: parsedIncome,
                    });
                    await refreshUser();
                } catch (err) {
                    console.error("Failed to sync profile details:", err);
                }
            }

            // Notify other parts of the frontend that dashboard data changed
            try {
                if (effectiveUserId) {
                    const key = `dashboardDataUpdated_${effectiveUserId}`;
                    localStorage.setItem(key, String(Date.now()));
                    localStorage.setItem('recent_application_submitted', JSON.stringify({ userId: effectiveUserId, email: effectiveUser?.email || formData.email, timestamp: Date.now() }));
                }
                // Dispatch an in-page event so same-tab listeners react immediately
                window.dispatchEvent(new Event('dashboard-data-changed'));
            } catch (err) {
                // ignore
            }

            // Clear saved data on success
            sessionStorage.removeItem("pending_loan_application");
            localStorage.removeItem("loan_application_draft");
            setSubmitted(true);
        } catch (e: unknown) {
            setError(e instanceof Error ? e.message : "Failed to submit");
        } finally {
            setSubmitting(false);
        }
    };

    if (existingApp && !submitted) {
        return (
            <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden" style={{ background: 'linear-gradient(135deg, #ede0ff 0%, #f3eaff 25%, #fdf6ff 55%, #fef3e8 80%, #fde8c8 100%)' }}>
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute top-0 left-0 w-[600px] h-[600px] rounded-full blur-[120px] opacity-50 z-0" style={{ background: 'radial-gradient(circle, #d8b4fe, transparent)' }} />
                    <div className="absolute bottom-0 right-0 w-[500px] h-[500px] rounded-full blur-[120px] opacity-40 z-0" style={{ background: 'radial-gradient(circle, #fed7aa, transparent)' }} />
                </div>

                <div className="relative z-10 max-w-xl w-full text-center animate-fade-in-up bg-white/90 backdrop-blur-xl p-8 md:p-10 rounded-3xl border border-purple-100 shadow-2xl">
                    <div className="w-20 h-20 bg-amber-500 text-white rounded-3xl flex items-center justify-center mx-auto mb-6 shadow-xl shadow-amber-500/30 border border-amber-400">
                        <span className="material-symbols-outlined text-4xl">block</span>
                    </div>

                    <h2 className="text-2xl md:text-3xl font-black text-gray-900 mb-4 tracking-tight">Application Limit Reached</h2>

                    <p className="text-gray-600 font-medium text-sm md:text-base mb-6 leading-relaxed">
                        Only <span className="font-bold text-[#6605c7]">1 active loan application</span> is permitted per student. You already have an active application in progress.
                    </p>

                    <div className="bg-purple-50/60 rounded-2xl p-5 border border-purple-100 mb-8 text-left space-y-2">
                        <div className="text-xs font-bold text-gray-400 uppercase tracking-wider">Your Active Application</div>
                        <div className="text-base font-black text-gray-900 flex items-center justify-between">
                            <span>{existingApp.bank && !existingApp.bank.toLowerCase().includes('any') ? existingApp.bank : 'Loan Application'}</span>
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 capitalize">
                                {existingApp.status}
                            </span>
                        </div>
                        <div className="text-xs text-gray-500 font-semibold">
                            Amount: ₹{existingApp.amount?.toLocaleString("en-IN") || '0'} {existingApp.universityName ? `• ${existingApp.universityName}` : ''}
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-4 justify-center">
                        <Link href="/dashboard#applications" className="px-8 py-4 bg-gradient-to-r from-[#9B51E0] to-[#E040FB] text-white text-xs uppercase tracking-[0.15em] font-black rounded-xl hover:brightness-110 shadow-lg shadow-purple-500/25 transition-all flex items-center justify-center gap-2">
                            <span className="material-symbols-outlined text-lg">dashboard</span>
                            View Active Application
                        </Link>
                        <Link href="/" className="px-6 py-4 bg-gray-100 text-gray-700 text-xs uppercase tracking-[0.15em] font-black rounded-xl hover:bg-gray-200 transition-all flex items-center justify-center gap-2">
                            Return Home
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    if (submitted) {
        const hasValidAppNum = Boolean(submittedApp?.applicationNumber && (submittedApp.applicationNumber.startsWith('VL-APP-') || submittedApp.applicationNumber.startsWith('VTU-APP-')));
        const appNumber = hasValidAppNum ? submittedApp.applicationNumber : null;
        const loginUrl = `/login?email=${encodeURIComponent(formData.email || "")}&redirect=${encodeURIComponent('/dashboard#applications')}`;

        return (
            <div className="min-h-screen flex items-center justify-center p-6 relative overflow-hidden" style={{ background: 'linear-gradient(135deg, #ede0ff 0%, #f3eaff 25%, #fdf6ff 55%, #fef3e8 80%, #fde8c8 100%)' }}>
                {/* Bright Success Decorations matching Homepage aesthetic */}
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute top-0 left-0 w-[600px] h-[600px] rounded-full blur-[120px] opacity-50 z-0" style={{ background: 'radial-gradient(circle, #d8b4fe, transparent)' }} />
                    <div className="absolute bottom-0 right-0 w-[500px] h-[500px] rounded-full blur-[120px] opacity-40 z-0" style={{ background: 'radial-gradient(circle, #fed7aa, transparent)' }} />
                    <div className="absolute top-1/3 right-1/3 w-64 h-64 rounded-full blur-[80px] opacity-20 z-0" style={{ background: 'radial-gradient(circle, #c4b5fd, transparent)' }} />
                    <div className="absolute inset-0 opacity-[0.04] z-0" style={{ backgroundImage: 'radial-gradient(circle, #6605c7 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
                </div>

                <div className="absolute -top-40 -right-40 w-[700px] h-[700px] rounded-full border border-purple-200/40 pointer-events-none z-0" />
                <div className="absolute -top-20 -right-20 w-[500px] h-[500px] rounded-full border border-purple-100/30 pointer-events-none z-0" />

                <div className="relative z-10 max-w-xl w-full text-center animate-fade-in-up">
                    <div className="mb-8 relative inline-block">
                        <div className="w-24 h-24 bg-emerald-500 rounded-[2rem] flex items-center justify-center shadow-2xl shadow-emerald-500/40 relative z-10 animate-bounce-slow border border-emerald-400">
                            <span className="material-symbols-outlined text-white text-5xl">verified</span>
                        </div>
                        <div className="absolute inset-0 bg-emerald-400 rounded-[2rem] blur-2xl opacity-30 animate-pulse" />
                    </div>

                    <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-3 tracking-tight" style={{ fontFamily: "'Noto Serif', 'Playfair Display', serif" }}>
                        Application Transmitted!
                    </h2>
                    <p className="text-gray-600 font-medium text-base sm:text-lg mb-6 leading-relaxed">
                        Your financing request for <span className="text-[#3A2EAB] font-black">{formData.university}</span> has been successfully logged.
                    </p>

                    {/* Application Details Summary Card */}
                    <div className="bg-white/95 backdrop-blur-xl p-6 sm:p-7 rounded-3xl border border-purple-100 shadow-xl mb-6 text-left space-y-3">
                        <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                            <div>
                                <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest block">Application Status</span>
                                <span className="text-base sm:text-lg font-black text-gray-900 font-mono tracking-tight">
                                    {appNumber || "Under Staff Review"}
                                </span>
                                {!appNumber && (
                                    <span className="text-xs text-slate-500 font-medium block mt-0.5">
                                        Application ID will be generated upon submission to bank by staff
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                            <div>
                                <span className="text-gray-400 block font-semibold">Amount</span>
                                <span className="font-bold text-gray-900 text-sm">₹{parseFloat(formData.amount.replace(/,/g, "") || "0").toLocaleString("en-IN")}</span>
                            </div>
                            <div>
                                <span className="text-gray-400 block font-semibold">Study Destination</span>
                                <span className="font-bold text-gray-900 text-sm">{formData.country === "Other" ? formData.otherCountry : formData.country}</span>
                            </div>
                        </div>

                        {!isAuthenticated ? (
                            <div className="mt-4 p-4 bg-purple-50/80 border border-purple-100 rounded-2xl flex items-start gap-3">
                                <span className="material-symbols-outlined text-[#6605c7] text-xl mt-0.5">account_circle</span>
                                <div className="text-xs text-gray-600 leading-relaxed">
                                    <strong className="text-gray-900 font-bold block mb-0.5">Login to Track Your Application</strong>
                                    To track approval progress, upload necessary documents, and receive bank sanction updates, please log in with your email <span className="font-bold text-[#6605c7]">({formData.email})</span>.
                                </div>
                            </div>
                        ) : (
                            <p className="text-gray-500 text-xs font-medium pt-2">
                                Our credit specialists are currently reviewing your eligibility. Expect a status update within <span className="text-gray-900 font-bold">24-48 hours</span>.
                            </p>
                        )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {!isAuthenticated ? (
                            <Link
                                href={loginUrl}
                                className="px-8 py-5 bg-gradient-to-r from-[#9B51E0] to-[#E040FB] text-white text-[11px] uppercase tracking-[0.2em] font-black rounded-2xl hover:brightness-110 hover:shadow-2xl hover:shadow-[#9B51E0]/30 transition-all flex items-center justify-center gap-3 shadow-lg shadow-purple-500/25"
                            >
                                <span className="material-symbols-outlined text-lg">login</span>
                                Login to VidyaLoans
                            </Link>
                        ) : (
                            <Link
                                href="/dashboard#applications"
                                className="px-8 py-5 bg-gradient-to-r from-[#9B51E0] to-[#E040FB] text-white text-[11px] uppercase tracking-[0.2em] font-black rounded-2xl hover:brightness-110 hover:shadow-2xl hover:shadow-[#9B51E0]/30 transition-all flex items-center justify-center gap-3 shadow-lg shadow-purple-500/25"
                            >
                                <span className="material-symbols-outlined text-lg">dashboard_customize</span>
                                Go to Dashboard
                            </Link>
                        )}
                        <Link
                            href="/"
                            className="px-8 py-5 bg-white text-gray-900 text-[11px] uppercase tracking-[0.2em] font-black rounded-2xl border border-gray-200 shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all flex items-center justify-center gap-3"
                        >
                            <span className="material-symbols-outlined text-lg">home</span>
                            Return Home
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    const isEmailLocked = Boolean(user?.email && formData.email);
    const isPhoneLocked = Boolean((user?.phoneNumber || user?.mobile) && formData.phone);
    const isDobLocked = Boolean(user?.dateOfBirth && formData.dateOfBirth);

    return (
        <div className="min-h-screen text-gray-900 overflow-hidden relative" style={{ background: 'linear-gradient(135deg, #ede0ff 0%, #f3eaff 25%, #fdf6ff 55%, #fef3e8 80%, #fde8c8 100%)' }}>
            {/* Bright Aesthetic Background Decorations mimicking the Homepage */}
            <div className="absolute inset-0 pointer-events-none">
                <div className="absolute top-0 left-0 w-[600px] h-[600px] rounded-full blur-[120px] opacity-50 z-0" style={{ background: 'radial-gradient(circle, #d8b4fe, transparent)' }} />
                <div className="absolute bottom-0 right-0 w-[500px] h-[500px] rounded-full blur-[120px] opacity-40 z-0" style={{ background: 'radial-gradient(circle, #fed7aa, transparent)' }} />
                <div className="absolute top-1/3 right-1/3 w-64 h-64 rounded-full blur-[80px] opacity-20 z-0" style={{ background: 'radial-gradient(circle, #c4b5fd, transparent)' }} />
                <div className="absolute inset-0 opacity-[0.04] z-0" style={{ backgroundImage: 'radial-gradient(circle, #6605c7 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
            </div>

            <div className="absolute -top-40 -right-40 w-[700px] h-[700px] rounded-full border border-purple-200/40 pointer-events-none z-0" />
            <div className="absolute -top-20 -right-20 w-[500px] h-[500px] rounded-full border border-purple-100/30 pointer-events-none z-0" />

            <div className="relative z-10 pt-32 pb-24 px-6 md:px-12">
                <div className="max-w-4xl mx-auto">
                    {/* Header Section */}
                    <div className="text-center mb-12 animate-fade-in-up">

                        <h1 className="text-4xl md:text-5xl lg:text-6xl font-bold text-gray-900 mb-6 tracking-tight font-display">
                            {formData.university ? (
                                <span>Apply for <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#3A2EAB] to-[#9B51E0]">{formData.university}</span></span>
                            ) : "Apply for Education Loan"}
                        </h1>

                    </div>

                    {formData.university && (
                        <div className="mb-8 bg-[#3A2EAB]/5 border border-[#3A2EAB]/10 text-[#3A2EAB] py-4 px-6 rounded-2xl flex items-center justify-center gap-3 text-sm font-extrabold shadow-sm animate-fade-in-up select-none">
                            <span className="text-lg">🎓</span>
                            <span>Financing your dream at <span className="underline decoration-[#9B51E0] decoration-2 underline-offset-4 font-black">{formData.university}</span>, {formData.country === "Other" ? formData.otherCountry : formData.country}</span>
                        </div>
                    )}

                    {/* Enhanced Progress Tracker */}
                    <div className="relative mb-16 max-w-2xl mx-auto">
                        <div className="absolute top-5 left-0 w-full h-[2px] bg-indigo-100/70 transition-all">
                            <div
                                className="h-full bg-gradient-to-r from-[#3A2EAB] to-[#9B51E0] transition-all duration-700 ease-out shadow-[0_0_10px_#3A2EAB]"
                                style={{ width: `${(step / 3) * 100}%` }}
                            />
                        </div>
                        <div className="relative flex justify-between">
                            {["Program Info", "Personal Identity", "Review"].map((s, i) => {
                                const isCompleted = step > i + 1;
                                const isActive = step === i + 1;
                                return (
                                    <div key={s} className="flex flex-col items-center gap-4">
                                        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center text-[13px] font-black transition-all duration-500 shadow-sm ${isCompleted ? "bg-emerald-50 text-emerald-600 rotate-[360deg] border border-emerald-200" : isActive ? "bg-[#3A2EAB] text-white shadow-indigo-500/40 scale-110 border border-[#3A2EAB]" : "bg-white text-gray-400 border border-gray-200"
                                            }`}>
                                            {isCompleted ? <span className="material-symbols-outlined text-lg">check</span> : i + 1}
                                        </div>
                                        <div className={`text-[10px] uppercase tracking-[0.15em] font-black transition-colors ${isActive ? "text-[#3A2EAB]" : isCompleted ? "text-emerald-600" : "text-gray-400"}`}>{s}</div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    <form id="apply-loan-form" onSubmit={(e) => { e.preventDefault(); }} className="bg-[#F8FAFC]/50 backdrop-blur-2xl rounded-[3rem] p-8 md:p-14 shadow-xl border border-white relative overflow-hidden">
                        <div className="absolute -top-32 -left-32 w-64 h-64 bg-[#3A2EAB]/5 rounded-full blur-3xl opacity-50" />

                        {/* Step 1: Loan Details */}
                        {step === 1 && (
                            <div className="space-y-10 animate-fade-in-up relative z-10">
                                <div className="flex items-center gap-4 mb-2">
                                    <div className="w-12 h-12 bg-purple-50 border border-purple-100 rounded-2xl flex items-center justify-center text-[#6605c7]">
                                        <span className="material-symbols-outlined text-2xl">account_balance</span>
                                    </div>
                                    <div>
                                        <h2 className="text-2xl font-bold text-gray-900 tracking-tight" style={{ fontFamily: "'Noto Serif', 'Playfair Display', serif" }}>Academic & Financial Details</h2>
                                        <p className="text-gray-500 text-sm font-medium">Specify your academic target and preferred lender</p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                    <SelectField name="loanType" id="apply-loanType" label="Field of Study" icon="category" value={formData.loanType} onChange={(v) => update("loanType", v)}
                                        options={loanTypes.map((t) => ({ value: t, label: t }))} error={stepErrors.loanType} />
                                    <SelectField name="country" id="apply-country" autoComplete="country-name" label="Destination Country" icon="public" value={formData.country} onChange={(v) => {
                                        update("country", v);
                                        if (v !== "Other") {
                                            update("otherCountry", "");
                                        }
                                        update("university", "");
                                    }}
                                        options={countryOptions.map((c) => ({ value: c, label: c }))} error={stepErrors.country} />
                                    {formData.country === "Other" && (
                                        <div className="md:col-span-2">
                                            <SearchableSelectField label="Specify Destination Country" icon="public" value={formData.otherCountry} onChange={(v) => {
                                                update("otherCountry", v);
                                                update("university", "");
                                            }}
                                                options={allCountries.map((c) => ({ value: c, label: c }))} error={stepErrors.otherCountry} placeholder="Search countries..." />
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-8">
                                    <FastAiUniversityInput
                                        value={formData.university}
                                        onChange={(v) => update("university", v.replace(/\d/g, ""))}
                                        country={formData.country}
                                        otherCountry={formData.otherCountry}
                                        onCountryChange={(detectedCountry) => {
                                            const isPredefined = ["USA", "UK", "Canada", "Australia", "Germany", "Ireland", "New Zealand"].includes(detectedCountry);
                                            if (isPredefined) {
                                                update("country", detectedCountry);
                                            } else {
                                                update("country", "Other");
                                                update("otherCountry", detectedCountry);
                                            }
                                        }}
                                        error={stepErrors.university}
                                        required
                                    />

                                    {/* Loan Amount Slider (0 - 1.5 Cr) */}
                                    <div className="bg-white/50 backdrop-blur-xl border border-gray-100 rounded-[2.5rem] p-6 md:p-8 shadow-sm space-y-5">
                                        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                                            <label className="text-[11px] uppercase tracking-[0.2em] font-black text-gray-500 flex items-center gap-2">
                                                <span className="material-symbols-outlined text-lg text-[#6605c7]">payments</span>
                                                Requested Loan Amount
                                            </label>
                                            <div className="flex flex-col items-start sm:items-end gap-1.5">
                                                <div className="flex items-center gap-1.5 bg-purple-50 border border-purple-100 px-4 py-2 rounded-2xl shadow-sm">
                                                    <span className="text-base font-black text-[#6605c7]">₹</span>
                                                    <input
                                                        id="apply-amount"
                                                        name="amount"
                                                        type="text"
                                                        value={formData.amount}
                                                        onChange={(e) => {
                                                            const formatted = formatIndianCurrency(e.target.value, 8);
                                                            update("amount", formatted);
                                                        }}
                                                        className="text-base font-black text-[#6605c7] bg-transparent text-right w-36 focus:outline-none"
                                                        placeholder="40,00,000"
                                                    />
                                                </div>
                                                {formData.amount && convertNumberToWords(formData.amount) && (
                                                    <span className="text-[11px] font-bold text-[#6605c7] bg-purple-100/70 border border-purple-200/50 px-3 py-1 rounded-xl shadow-xs">
                                                        {convertNumberToWords(formData.amount)} Rupees
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="relative pt-4 pb-2 px-1">
                                            <input
                                                type="range"
                                                min="1"
                                                max="150"
                                                step="1"
                                                value={amountLakhs}
                                                onChange={(e) => handleSliderChange(Number(e.target.value))}
                                                className="w-full h-2.5 rounded-lg appearance-none cursor-pointer accent-[#6605c7] focus:outline-none transition-all duration-300"
                                                style={{
                                                    background: `linear-gradient(to right, #6605c7 0%, #6605c7 ${(amountLakhs / 150) * 100}%, #f3e8ff ${(amountLakhs / 150) * 100}%, #f3e8ff 100%)`
                                                }}
                                            />
                                            <div className="flex justify-between text-[10px] font-black text-gray-400 uppercase tracking-wider mt-4 px-1 select-none">
                                                <span>1L</span>
                                                <span>20L</span>
                                                <span>40L</span>
                                                <span>60L</span>
                                                <span>80L</span>
                                                <span>1Cr</span>
                                                <span>1.2Cr</span>
                                                <span>1.4Cr</span>
                                                <span>1.5Cr</span>
                                            </div>
                                        </div>

                                        {stepErrors.amount && (
                                            <p className="text-rose-500 text-xs font-bold mt-1.5 flex items-center gap-1.5">
                                                <span className="material-symbols-outlined text-sm">warning</span>
                                                {stepErrors.amount}
                                            </p>
                                        )}
                                    </div>

                                    <div className="grid grid-cols-1 gap-8">
                                        <SelectField name="admissionStatus" id="apply-admissionStatus" label="Admission Status" icon="verified" value={formData.admissionStatus} onChange={(v) => update("admissionStatus", v)}
                                            options={[
                                                { value: "confirmed", label: "Confirmed Admission" },
                                                { value: "conditional", label: "Conditional Offer" },
                                                { value: "waiting", label: "Awaiting Result" },
                                                { value: "planning", label: "Planning Stage" }
                                            ]} error={stepErrors.admissionStatus} required />
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Step 2: Personal Info */}
                        {step === 2 && (
                            <div className="space-y-10 animate-fade-in-up relative z-10">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-4">
                                        <div className="w-12 h-12 bg-indigo-50 border border-indigo-100 rounded-2xl flex items-center justify-center text-[#3A2EAB]">
                                            <span className="material-symbols-outlined text-2xl">person_pin</span>
                                        </div>
                                        <div>
                                            <h2 className="text-2xl font-bold text-gray-900 tracking-tight" style={{ fontFamily: "'Noto Serif', 'Playfair Display', serif" }}>Personal Identity</h2>
                                            <p className="text-gray-500 text-sm font-medium">Help us verify your profile for instant approval</p>
                                        </div>
                                    </div>
                                    {user?.firstName && (
                                        <div className="hidden md:flex items-center gap-2 px-4 py-2 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 text-[10px] font-black uppercase tracking-wider">
                                            <span className="material-symbols-outlined text-[14px]">verified_user</span>
                                            Verified Profile
                                        </div>
                                    )}
                                </div>

                                {/* Card 1: Primary Applicant Details */}
                                <div className="bg-white border border-gray-100 rounded-3xl p-6 md:p-8 shadow-[0_4px_25_rgba(0,0,0,0.02)] space-y-6">
                                    <div className="flex items-center gap-2.5 pb-4 border-b border-gray-100/70">
                                        <span className="material-symbols-outlined text-xl text-[#3A2EAB]">person</span>
                                        <h3 className="text-sm font-black uppercase tracking-wider text-gray-800">Primary Applicant Details</h3>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                        <InputField name="firstName" id="apply-firstName" autoComplete="given-name" label="Given Name" icon="person" value={formData.firstName} onChange={(v) => update("firstName", v.replace(/[^A-Za-z\s.-]/g, "").slice(0, 50))} placeholder="Rahul" error={stepErrors.firstName} required />
                                        <InputField name="lastName" id="apply-lastName" autoComplete="family-name" label="Surname" icon="person" value={formData.lastName} onChange={(v) => update("lastName", v.replace(/[^A-Za-z\s.-]/g, "").slice(0, 50))} placeholder="Sharma" error={stepErrors.lastName} required />
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                        <InputField
                                            name="email"
                                            id="apply-email"
                                            autoComplete="email"
                                            label="Email Address"
                                            icon="mail"
                                            value={formData.email}
                                            onChange={(v) => update("email", v.trim().toLowerCase().slice(0, 80))}
                                            placeholder="rahul@example.com"
                                            type="email"
                                            error={stepErrors.email}
                                            required
                                            maxLength={80}
                                            disabled={isEmailLocked}
                                        />
                                        <div className="space-y-3">
                                            <label htmlFor="apply-phone" className="text-[10px] uppercase tracking-[0.2em] font-black text-gray-500 flex items-center justify-between cursor-pointer">
                                                <span>Mobile Number <span className="text-red-500 ml-1">*</span></span>
                                                {/* {isPhoneLocked && (
                                                    <span className="text-[9px] font-extrabold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 flex items-center gap-1">
                                                        <span className="material-symbols-outlined text-[11px]">lock</span>
                                                        Locked
                                                    </span>
                                                )} */}
                                            </label>
                                            <div className="relative group">
                                                <div className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center gap-1.5 text-gray-400 select-none">
                                                    <span className="text-lg">🇮🇳</span>
                                                    <span className="text-xs font-bold text-gray-500">+91</span>
                                                </div>
                                                <input
                                                    id="apply-phone"
                                                    name="phone"
                                                    autoComplete="tel"
                                                    type="tel"
                                                    disabled={isPhoneLocked}
                                                    readOnly={isPhoneLocked}
                                                    value={formData.phone.startsWith("+91 ") ? formData.phone.replace("+91 ", "") : formData.phone.replace(/^\+91/, "")}
                                                    onChange={(e) => {
                                                        if (!isPhoneLocked) {
                                                            const cleaned = e.target.value.replace(/\D/g, "").slice(0, 10);
                                                            update("phone", cleaned);
                                                        }
                                                    }}
                                                    placeholder="98237 49821"
                                                    maxLength={10}
                                                    className={`w-full pl-20 pr-6 py-4 border rounded-2xl shadow-sm outline-none text-sm font-bold transition-all ${isPhoneLocked
                                                        ? "bg-gray-100/80 cursor-not-allowed text-gray-500 border-gray-200 select-none"
                                                        : "bg-white/70 focus:bg-white text-gray-900 " +
                                                        (stepErrors.phone
                                                            ? "border-red-300 ring-2 ring-red-100"
                                                            : "border-gray-200 focus:border-[#6605c7]/50 focus:ring-4 focus:ring-purple-100 hover:border-gray-300")
                                                        }`}
                                                />
                                            </div>
                                            {stepErrors.phone && <p className="text-red-500 text-[10px] font-black uppercase tracking-wider pl-1">{stepErrors.phone}</p>}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                        <div className="relative">
                                            <DatePicker
                                                name="dateOfBirth"
                                                id="apply-dateOfBirth"
                                                autoComplete="bday"
                                                label="Date of Birth"
                                                value={formData.dateOfBirth}
                                                onChange={(v) => update("dateOfBirth", v)}
                                                error={stepErrors.dateOfBirth}
                                                required
                                                disabled={isDobLocked}
                                            />
                                        </div>
                                        <div className="relative">
                                            <InputField
                                                name="pincode"
                                                id="apply-pincode"
                                                autoComplete="postal-code"
                                                label="Residential Pincode"
                                                icon="pin_drop"
                                                value={formData.pincode}
                                                onChange={(v) => {
                                                    const numericVal = v.replace(/\D/g, "").slice(0, 6);
                                                    update("pincode", numericVal);
                                                    if (numericVal.length < 6) {
                                                        setFormData(prev => {
                                                            if (lastAutoAddress && (prev.address === lastAutoAddress || prev.address.includes(lastAutoAddress))) {
                                                                return { ...prev, address: "" };
                                                            }
                                                            return prev;
                                                        });
                                                    }
                                                    if (numericVal.length === 6) {
                                                        resolvePincode(numericVal);
                                                    }
                                                }}
                                                placeholder="e.g. 400001"
                                                error={stepErrors.pincode}
                                                required
                                            />
                                            {resolvingPincode && (
                                                <span className="absolute top-2 right-2 text-[10px] text-purple-600 font-semibold flex items-center gap-1 animate-pulse">
                                                    <span className="material-symbols-outlined text-xs animate-spin">sync</span>
                                                    Auto-filling location...
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 gap-8">
                                        <InputField name="address" id="apply-address" autoComplete="street-address" label="Residential Address" icon="location_on" value={formData.address} onChange={(v) => update("address", v)} placeholder="e.g. Flat No, Street, Locality, City, State" error={stepErrors.address} required />
                                        {pincodeSuggestion && formData.address !== pincodeSuggestion && (
                                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-purple-50/80 border border-purple-200/80 rounded-2xl text-xs -mt-4 animate-fade-in">
                                                <span className="text-gray-700 flex items-center gap-2 font-medium">
                                                    <span className="material-symbols-outlined text-[#6605c7] text-base">pin_drop</span>
                                                    <span>Suggested from Pincode: <strong className="text-gray-900 font-bold">{pincodeSuggestion}</strong></span>
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const combined = formData.address.trim()
                                                            ? `${formData.address.trim()}, ${pincodeSuggestion}`
                                                            : pincodeSuggestion;
                                                        update("address", combined);
                                                        setLastAutoAddress(pincodeSuggestion);
                                                    }}
                                                    className="px-3.5 py-1.5 bg-white border border-purple-200 text-[#6605c7] font-bold rounded-xl hover:bg-purple-100 transition-all text-[11px] shadow-xs cursor-pointer self-start sm:self-auto"
                                                >
                                                    Append to Address
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Card 2: Co-Applicant & Financials */}
                                <div className="bg-white border border-gray-100 rounded-3xl p-6 md:p-8 shadow-[0_4px_25_rgba(0,0,0,0.02)] space-y-6">
                                    <div className="flex items-center gap-2.5 pb-4 border-b border-gray-100/70">
                                        <span className="material-symbols-outlined text-xl text-[#3A2EAB]">group</span>
                                        <h3 className="text-sm font-black uppercase tracking-wider text-gray-800">Co-Applicant & Financials</h3>
                                    </div>

                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                        <InputField
                                            name="coApplicantName"
                                            id="apply-coApplicantName"
                                            autoComplete="name"
                                            label="Co-Applicant Full Name"
                                            icon="person"
                                            value={formData.coApplicantName}
                                            onChange={(v) => update("coApplicantName", v.replace(/[^A-Za-z\s.-]/g, "").slice(0, 50))}
                                            placeholder="e.g. Ramesh Sharma"
                                            error={
                                                stepErrors.coApplicantName ||
                                                (formData.coApplicantName.trim() &&
                                                    `${formData.firstName || ""} ${formData.lastName || ""}`.trim() &&
                                                    formData.coApplicantName.trim().toLowerCase().replace(/\s+/g, " ") ===
                                                    `${formData.firstName || ""} ${formData.lastName || ""}`.trim().toLowerCase().replace(/\s+/g, " ")
                                                    ? "Co-applicant name cannot be the same as the applicant's name"
                                                    : undefined)
                                            }
                                            required
                                        />
                                        <SelectField name="coApplicant" id="apply-coApplicant" label="Relationship" icon="family_history" value={formData.coApplicant} onChange={(v) => {
                                            update("coApplicant", v);
                                            if (v !== "other") {
                                                update("otherRelation", "");
                                            }
                                        }}
                                            options={[
                                                { value: "mother", label: "Mother" },
                                                { value: "father", label: "Father" },
                                                { value: "spouse", label: "Spouse" },
                                                { value: "brother", label: "Brother" },
                                                { value: "sister", label: "Sister" },
                                                { value: "other", label: "Other" }
                                            ]} error={stepErrors.coApplicant} required />
                                        {formData.coApplicant === "other" && (
                                            <InputField
                                                name="otherRelation"
                                                id="apply-otherRelation"
                                                label="If Other, Specify Relation"
                                                icon="people"
                                                value={formData.otherRelation}
                                                onChange={(v) => update("otherRelation", v)}
                                                placeholder="e.g. Uncle"
                                                error={stepErrors.otherRelation}
                                                required
                                            />
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                        <InputField
                                            name="coApplicantPhone"
                                            id="apply-coApplicantPhone"
                                            autoComplete="tel"
                                            label="Co-Applicant Phone Number"
                                            icon="call"
                                            value={formData.coApplicantPhone}
                                            onChange={(v) => update("coApplicantPhone", v.replace(/\D/g, "").slice(0, 10))}
                                            placeholder="e.g. 9876543210"
                                            error={
                                                stepErrors.coApplicantPhone ||
                                                (formData.coApplicantPhone.trim().length === 10 &&
                                                    (formData.phone || "").replace(/\D/g, "").slice(-10) === formData.coApplicantPhone.trim().replace(/\D/g, "").slice(-10)
                                                    ? "Co-applicant phone number cannot be the same as the applicant's phone number"
                                                    : undefined)
                                            }
                                            required
                                        />
                                        <InputField
                                            name="coApplicantEmail"
                                            id="apply-coApplicantEmail"
                                            autoComplete="email"
                                            label="Co-Applicant Email / Gmail"
                                            icon="mail"
                                            type="email"
                                            value={formData.coApplicantEmail}
                                            onChange={(v) => {
                                                const cleaned = v.toLowerCase().replace(/[^a-z0-9@._%+-]/g, "").slice(0, 100);
                                                update("coApplicantEmail", cleaned);
                                            }}
                                            placeholder="e.g. coapplicant@gmail.com"
                                            error={
                                                stepErrors.coApplicantEmail ||
                                                (formData.coApplicantEmail.trim() &&
                                                    formData.email.trim() &&
                                                    formData.coApplicantEmail.trim().toLowerCase() === formData.email.trim().toLowerCase()
                                                    ? "Co-applicant email cannot be the same as the applicant's email address"
                                                    : undefined)
                                            }
                                            required
                                        />
                                    </div>

                                    <div className="grid grid-cols-1 gap-8">
                                        <div className="space-y-3">
                                            <label htmlFor="apply-income" className="text-[10px] uppercase tracking-[0.2em] font-black text-gray-500 cursor-pointer">
                                                Co-Applicant Gross Annual Income <span className="text-red-500 ml-1">*</span>
                                            </label>
                                            <div className="relative group">
                                                <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-600 font-bold text-sm pointer-events-none">
                                                    ₹
                                                </div>
                                                <input
                                                    id="apply-income"
                                                    name="income"
                                                    type="text"
                                                    value={formData.income}
                                                    onChange={(e) => update("income", formatIndianCurrency(e.target.value, 8))}
                                                    placeholder="20,00,000"
                                                    className={`w-full pl-8 pr-44 py-4 bg-white border rounded-2xl shadow-sm outline-none text-sm font-bold text-gray-900 focus:bg-white transition-all ${stepErrors.income ? "border-red-300 ring-2 ring-red-100" : "border-gray-200 focus:border-[#3A2EAB]/50 focus:ring-4 focus:ring-[#3A2EAB]/10 hover:border-gray-300"}`}
                                                />
                                                {formData.income && (
                                                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-extrabold text-[#3A2EAB] bg-[#3A2EAB]/5 px-2.5 py-1 rounded-lg border border-[#3A2EAB]/10 animate-fadeIn pointer-events-none truncate max-w-[170px]">
                                                        ({convertNumberToWords(formData.income)})
                                                    </div>
                                                )}
                                            </div>
                                            {stepErrors.income && <p className="text-red-500 text-[10px] font-black uppercase tracking-wider pl-1">{stepErrors.income}</p>}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        )}

                        {step === 3 && (
                            <div className="space-y-12 animate-fade-in-up relative z-10">
                                <div className="flex items-center justify-center gap-4 mb-8">
                                    <div className="w-12 h-12 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-center text-emerald-600 shrink-0 shadow-sm">
                                        <span className="material-symbols-outlined text-2xl">rate_review</span>
                                    </div>
                                    <div>
                                        <h2 className="text-2xl font-bold text-gray-900 tracking-tight" style={{ fontFamily: "'Noto Serif', 'Playfair Display', serif" }}>Validate Your File</h2>
                                        <p className="text-gray-500 text-sm font-medium">Verify all details before submission</p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                                    {/* Loan Details Section */}
                                    <div className="space-y-4">
                                        <h3 className="text-[11px] uppercase tracking-[0.2em] font-black text-[#6605c7] mb-6 flex items-center gap-3">
                                            <div className="w-8 h-8 bg-purple-50 border border-purple-100 rounded-xl flex items-center justify-center">
                                                <span className="material-symbols-outlined text-sm">account_balance</span>
                                            </div>
                                            Loan Details
                                        </h3>
                                        <div className="bg-white/70 rounded-[2rem] p-8 border border-gray-100 shadow-sm space-y-4">
                                            {[
                                                { label: "Field of Study", value: formData.loanType },
                                                { label: "Required Amount", value: formData.amount ? `₹${Number(formData.amount.replace(/,/g, "")).toLocaleString("en-IN")}` : "" },
                                                { label: "Destination", value: formData.country === "Other" ? formData.otherCountry : formData.country },
                                                { label: "University", value: formData.university },
                                            ].filter((f) => f.value).map((f) => (
                                                <div key={f.label} className="flex justify-between items-center py-3 border-b border-gray-100/50 last:border-0">
                                                    <span className="text-gray-400 text-xs font-bold uppercase tracking-wider">{f.label}</span>
                                                    <span className="font-black text-[13px] text-gray-900">{f.value}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Personal Info Section */}
                                    <div className="space-y-4">
                                        <h3 className="text-[11px] uppercase tracking-[0.2em] font-black text-indigo-600 mb-6 flex items-center gap-3">
                                            <div className="w-8 h-8 bg-indigo-50 border border-indigo-100 rounded-xl flex items-center justify-center">
                                                <span className="material-symbols-outlined text-sm">person_filled</span>
                                            </div>
                                            Applicant Identity
                                        </h3>
                                        <div className="bg-white/70 rounded-[2rem] p-8 border border-gray-100 shadow-sm space-y-4">
                                            {[
                                                { label: "Name", value: `${formData.firstName} ${formData.lastName}`.trim() },
                                                { label: "Email ID", value: formData.email },
                                                { label: "Mobile No", value: formData.phone },
                                                {
                                                    label: "Birth Record", value: (() => {
                                                        if (!formData.dateOfBirth) return "";
                                                        // Handle DD-MM-YYYY format (from DatePicker and backend)
                                                        if (/^\d{2}-\d{2}-\d{4}$/.test(formData.dateOfBirth)) {
                                                            const [dd, mm, yyyy] = formData.dateOfBirth.split("-").map(Number);
                                                            const d = new Date(yyyy, mm - 1, dd);
                                                            return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
                                                        }
                                                        // Fallback: ISO or other formats
                                                        const fallback = new Date(formData.dateOfBirth);
                                                        return isNaN(fallback.getTime()) ? formData.dateOfBirth : fallback.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
                                                    })()
                                                },
                                                { label: "Co-Applicant Name", value: formData.coApplicant === "none" ? "" : formData.coApplicantName },
                                                { label: "Co-Applicant Relation", value: formData.coApplicant === "none" ? "None" : formData.coApplicant === "other" ? (formData.otherRelation ? formData.otherRelation.charAt(0).toUpperCase() + formData.otherRelation.slice(1) : "Other") : formData.coApplicant ? formData.coApplicant.charAt(0).toUpperCase() + formData.coApplicant.slice(1) : "" },
                                                { label: "Co-Applicant Mobile", value: formData.coApplicant === "none" ? "" : formData.coApplicantPhone },
                                                { label: "Co-Applicant Email", value: formData.coApplicant === "none" ? "" : formData.coApplicantEmail },
                                                { label: "Co-App Income", value: formData.income && formData.coApplicant !== "none" ? `₹${Number(formData.income.replace(/,/g, "")).toLocaleString("en-IN")}` : "" },
                                                // { label: "Collateral", value: formData.collateral.split(':')[0] },
                                                { label: "Residential Pincode", value: formData.pincode },
                                            ].filter((f) => f.value).map((f) => (
                                                <div key={f.label} className="flex justify-between items-center py-3 border-b border-gray-100/50 last:border-0">
                                                    <span className="text-gray-400 text-xs font-bold uppercase tracking-wider">{f.label}</span>
                                                    <span className="font-black text-[13px] text-gray-900">{f.value}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>



                                {error && (
                                    <div className="px-6 py-4 bg-red-50 border border-red-200 rounded-2xl text-red-600 text-[13px] font-bold flex items-center gap-3 animate-bounce">
                                        <span className="material-symbols-outlined text-xl">error</span>
                                        {error}
                                    </div>
                                )}
                                {!isAuthenticated && (
                                    <div className="px-6 py-5 bg-purple-50/80 border border-purple-200/80 rounded-3xl text-purple-900 text-sm font-medium flex items-center gap-4 shadow-sm">
                                        <div className="w-10 h-10 bg-purple-100 rounded-full flex items-center justify-center text-[#6605c7] shadow-sm border border-purple-200">
                                            <span className="material-symbols-outlined">verified_user</span>
                                        </div>
                                        <div className="text-xs md:text-sm">
                                            <span className="font-bold text-gray-900">Direct Submission:</span> No prior login required. Submitting will register your file with our student loan advisors immediately.
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* Validation Error Summary */}
                        {step < 3 && Object.keys(stepErrors).length > 0 && (
                            <div id="apply-step-errors-summary" className="p-4 bg-rose-50 border border-rose-200 rounded-2xl animate-fade-in text-left mt-8 relative z-10 shadow-xs">
                                <div className="flex items-center gap-2 text-rose-700 font-bold text-xs uppercase tracking-wider mb-2">
                                    <span className="material-symbols-outlined text-base text-rose-600">error</span>
                                    <span>Please correct the following fields ({Object.keys(stepErrors).length})</span>
                                </div>
                                <ul className="list-disc list-inside space-y-1 text-xs text-rose-600 font-medium">
                                    {Object.entries(stepErrors).map(([key, msg]) => (
                                        <li key={key}>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const el = document.getElementById(`apply-${key}`) || document.querySelector(`[name="${key}"]`);
                                                    el?.scrollIntoView({ behavior: "smooth", block: "center" });
                                                    (el as HTMLElement)?.focus?.();
                                                }}
                                                className="hover:underline text-left font-semibold cursor-pointer"
                                            >
                                                {msg}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {/* Navigation Actions */}
                        <div className="flex flex-col sm:flex-row justify-between items-center gap-6 mt-16 pt-10 border-t border-gray-100/50 relative z-10">
                            {step > 1 ? (
                                <button onClick={back} className="w-full sm:w-auto px-10 py-4 bg-white text-gray-600 border border-gray-200 text-[11px] uppercase tracking-[0.2em] font-black rounded-2xl hover:bg-gray-50 hover:text-gray-900 shadow-sm transition-all flex items-center justify-center gap-3 group">
                                    <span className="material-symbols-outlined text-sm group-hover:-translate-x-1 transition-transform">arrow_back</span>
                                    Previous Stage
                                </button>
                            ) : <div />}

                            <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
                                {step < 3 ? (
                                    <button
                                        onClick={next}
                                        disabled={step === 1 && validatingUniversity}
                                        className="w-full sm:w-auto px-12 py-4 bg-gradient-to-r from-[#9B51E0] to-[#E040FB] text-white text-[11px] uppercase tracking-[0.2em] font-black rounded-2xl hover:brightness-110 hover:shadow-[0_0_20px_rgba(155,81,224,0.4)] transition-all flex items-center justify-center gap-3 group border border-[#e040fb]/30 active:scale-98 disabled:opacity-50 cursor-pointer"
                                    >
                                        {step === 1 && validatingUniversity ? (
                                            <>
                                                <span className="material-symbols-outlined animate-spin text-sm">progress_activity</span>
                                                Verifying target...
                                            </>
                                        ) : (
                                            <>
                                                {step === 2 ? "Save & Continue" : "Next"}
                                                <span className="material-symbols-outlined text-sm group-hover:translate-x-1 transition-transform">arrow_forward</span>
                                            </>
                                        )}
                                    </button>
                                ) : (
                                    <button
                                        onClick={handleSubmit}
                                        disabled={submitting}
                                        className="w-full sm:w-auto px-16 py-4 bg-gradient-to-r from-[#9B51E0] to-[#E040FB] text-white text-[11px] uppercase tracking-[0.2em] font-black rounded-2xl hover:brightness-110 hover:shadow-[0_0_30px_rgba(155,81,224,0.4)] disabled:opacity-50 transition-all flex items-center justify-center gap-4 group relative overflow-hidden active:scale-98 border border-[#e040fb]/30"
                                    >
                                        {submitting ? (
                                            <span className="material-symbols-outlined animate-spin text-xl">progress_activity</span>
                                        ) : (
                                            <>
                                                <span className="material-symbols-outlined text-lg group-hover:scale-125 transition-transform">rocket_launch</span>
                                                Submit Final Application
                                            </>
                                        )}
                                        <div className="absolute top-0 -left-full w-full h-full bg-white/20 skew-x-[-25deg] group-hover:left-[200%] transition-all duration-[1.5s]" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </form>

                    {/* Footer Info */}
                    <div className="mt-12 flex flex-col md:flex-row items-center justify-center gap-8 text-[10px] font-black text-gray-500 uppercase tracking-widest relative z-10 select-none">
                        <div className="flex items-center gap-2">
                            <span className="text-emerald-500 text-xs">🔒</span>
                            256-Bit AES Encrypted
                        </div>
                        <div className="w-1.5 h-1.5 bg-gray-300 rounded-full hidden md:block" />
                        <div className="flex items-center gap-2">
                            <span className="text-[#3A2EAB] text-xs">🏛</span>
                            RBI Licensed Lenders
                        </div>
                        <div className="w-1.5 h-1.5 bg-gray-300 rounded-full hidden md:block" />
                        <div className="flex items-center gap-2">
                            <span className="text-emerald-500 text-xs">✅</span>
                            VidyaLoan Assurance
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function InputField({ label, icon, value, onChange, placeholder, type = "text", error, required, onFocus, onBlur, maxLength, disabled, name, id, autoComplete }: {
    label: string; icon?: string; value: string; onChange: (v: string) => void;
    placeholder?: string; type?: string; error?: string; required?: boolean;
    onFocus?: () => void; onBlur?: () => void; maxLength?: number; disabled?: boolean;
    name?: string; id?: string; autoComplete?: string;
}) {
    const inputId = id || (name ? `apply-${name}` : undefined);
    return (
        <div className="space-y-3">
            <label htmlFor={inputId} className="text-[10px] uppercase tracking-[0.2em] font-black text-gray-500 flex items-center justify-between cursor-pointer">
                <span>{label} {required && <span className="text-red-500 ml-1">*</span>}</span>
                {/* {disabled && (
                    <span className="text-[9px] font-extrabold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 flex items-center gap-1">
                        <span className="material-symbols-outlined text-[11px]">lock</span>
                        Locked
                    </span>
                )
                } */}
            </label>
            <div className="relative group">
                {icon && (
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-[#6605c7] transition-all">
                        <span className="material-symbols-outlined text-xl">{icon}</span>
                    </div>
                )}
                <input
                    id={inputId}
                    name={name}
                    autoComplete={autoComplete}
                    type={type}
                    value={value}
                    onChange={(e) => !disabled && onChange(e.target.value)}
                    onFocus={onFocus}
                    onBlur={onBlur}
                    placeholder={placeholder}
                    maxLength={maxLength}
                    disabled={disabled}
                    className={`w-full ${icon ? 'pl-12' : 'px-6'} pr-6 py-4 border rounded-2xl shadow-sm transition-all outline-none text-sm font-bold text-gray-900 placeholder:text-gray-400 ${disabled ? "bg-gray-100/80 cursor-not-allowed text-gray-500 border-gray-200 select-none" : "bg-white/70 focus:bg-white " + (error ? "border-red-300 ring-2 ring-red-100" : "border-gray-200 focus:border-[#6605c7]/50 focus:ring-4 focus:ring-purple-100 hover:border-gray-300")}`}
                />
            </div>
            {error && <p className="text-red-500 text-[10px] font-black uppercase tracking-wider pl-1">{error}</p>}
        </div>
    );
}

function SelectField({ label, icon, value, onChange, options, error, required, name, id, autoComplete }: {
    label: string; icon?: string; value: string; onChange: (v: string) => void;
    options: { value: string; label: string }[]; error?: string; required?: boolean;
    name?: string; id?: string; autoComplete?: string;
}) {
    const selectId = id || (name ? `apply-${name}` : undefined);
    // Deduplicate options by value to prevent React duplicate key warnings
    const uniqueOptions = options.filter((o, idx, arr) => arr.findIndex((x) => x.value === o.value) === idx);

    return (
        <div className="space-y-3">
            <label htmlFor={selectId} className="text-[10px] uppercase tracking-[0.2em] font-black text-gray-500 cursor-pointer">
                {label} {required && <span className="text-red-500 ml-1">*</span>}
            </label>
            <div className="relative group">
                {icon && (
                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-[#6605c7] pointer-events-none transition-all">
                        <span className="material-symbols-outlined text-xl">{icon}</span>
                    </div>
                )}
                <select
                    id={selectId}
                    name={name}
                    autoComplete={autoComplete}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    className={`w-full ${icon ? 'pl-12' : 'px-6'} pr-10 py-4 bg-white/70 border rounded-2xl shadow-sm appearance-none outline-none text-sm font-bold text-gray-900 focus:bg-white transition-all cursor-pointer ${error ? "border-red-300 ring-2 ring-red-100" : "border-gray-200 focus:border-[#6605c7]/50 focus:ring-4 focus:ring-purple-100 hover:border-gray-300"}`}
                >
                    <option value="" disabled className="text-gray-400">Choose Option...</option>
                    {uniqueOptions.map((o, idx) => (
                        <option key={`${o.value}-${idx}`} value={o.value} className="bg-white text-gray-900">
                            {o.label}
                        </option>
                    ))}
                </select>
                <div className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">
                    <span className="material-symbols-outlined text-lg">expand_more</span>
                </div>
            </div>
            {error && <p className="text-red-500 text-[10px] font-black uppercase tracking-wider pl-1">{error}</p>}
        </div>
    );
}

function SearchableSelectField({ label, icon, value, onChange, options, error, required, placeholder = "Search..." }: {
    label: string; icon?: string; value: string; onChange: (v: string) => void;
    options: { value: string; label: string }[]; error?: string; required?: boolean;
    placeholder?: string;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [search, setSearch] = useState("");
    const dropdownRef = useRef<HTMLDivElement>(null);

    // Deduplicate options by value to prevent React duplicate key warnings
    const uniqueOptions = options.filter((o, idx, arr) => arr.findIndex((x) => x.value === o.value) === idx);

    // Filter options based on search query
    const filteredOptions = uniqueOptions.filter(o =>
        o.label.toLowerCase().includes(search.toLowerCase())
    );

    // Selected label
    const selectedOption = uniqueOptions.find(o => o.value === value);
    const selectedLabel = selectedOption ? selectedOption.label : "Choose Option...";

    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, []);

    // Reset search when dropdown opens/closes
    useEffect(() => {
        if (!isOpen) {
            setSearch("");
        }
    }, [isOpen]);

    return (
        <div className="space-y-3" ref={dropdownRef}>
            <label className="text-[10px] uppercase tracking-[0.2em] font-black text-gray-500">
                {label} {required && <span className="text-red-500 ml-1">*</span>}
            </label>
            <div className="relative">
                {/* Trigger Button */}
                <button
                    type="button"
                    onClick={() => setIsOpen(!isOpen)}
                    className={`w-full text-left ${icon ? 'pl-12' : 'px-6'} pr-10 py-4 bg-white/70 border rounded-2xl shadow-sm outline-none text-sm font-bold text-gray-900 focus:bg-white transition-all cursor-pointer flex items-center justify-between ${error ? "border-red-300 ring-2 ring-red-100" : "border-gray-200 focus:border-[#6605c7]/50 focus:ring-4 focus:ring-purple-100 hover:border-gray-300"}`}
                >
                    <span className="truncate">{selectedLabel}</span>
                    <span className="material-symbols-outlined text-lg text-gray-400">expand_more</span>
                </button>

                {icon && (
                    <div className="absolute left-4 top-[18px] text-gray-400 pointer-events-none transition-all">
                        <span className="material-symbols-outlined text-xl">{icon}</span>
                    </div>
                )}

                {/* Dropdown Card */}
                {isOpen && (
                    <div className="absolute z-50 left-0 right-0 mt-2 bg-white border border-purple-150 rounded-2xl shadow-xl max-h-80 overflow-hidden flex flex-col animate-fade-in">
                        {/* Search Input */}
                        <div className="p-3 border-b border-gray-100 bg-gray-50/50 sticky top-0 z-10 flex items-center gap-2">
                            <span className="material-symbols-outlined text-gray-400 text-lg">search</span>
                            <input
                                type="text"
                                placeholder={placeholder}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className="w-full bg-transparent border-0 outline-none text-xs font-bold text-gray-800 placeholder:text-gray-400 py-1"
                                autoFocus
                            />
                            {search && (
                                <button
                                    type="button"
                                    onClick={() => setSearch("")}
                                    className="text-gray-400 hover:text-gray-600 transition"
                                >
                                    <span className="material-symbols-outlined text-sm">close</span>
                                </button>
                            )}
                        </div>

                        {/* Options List */}
                        <div className="overflow-y-auto max-h-60 divide-y divide-gray-50">
                            {filteredOptions.length > 0 ? (
                                filteredOptions.map((o, idx) => {
                                    const isSelected = o.value === value;
                                    return (
                                        <button
                                            key={`${o.value}-${idx}`}
                                            type="button"
                                            onClick={() => {
                                                onChange(o.value);
                                                setIsOpen(false);
                                            }}
                                            className={`w-full px-5 py-3 text-left text-xs font-bold text-gray-700 hover:text-[#6605c7] hover:bg-purple-50/50 transition-all flex items-center justify-between ${isSelected ? 'bg-purple-50/70 text-[#6605c7]' : ''}`}
                                        >
                                            <span>{o.label}</span>
                                            {isSelected && (
                                                <span className="material-symbols-outlined text-[#6605c7] text-sm">check</span>
                                            )}
                                        </button>
                                    );
                                })
                            ) : (
                                <div className="px-5 py-4 text-center text-xs text-gray-400 font-medium">
                                    No countries found
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
            {error && <p className="text-red-500 text-[10px] font-black uppercase tracking-wider pl-1">{error}</p>}
        </div>
    );
}
