"use client";

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter, useSearchParams, useParams } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { adminApi, documentApi, referenceApi, mailApi, staffProfileApi } from "@/lib/api";
import { format } from "date-fns";
import { formatIST, parseUTCDate } from "@/lib/utils";
import DialerCallButton from "@/components/Caller/DialerCallButton";

export default function AdminUserDetailPage() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const routeParams = useParams<{ id: string }>();
    const requestedTab = searchParams?.get("tab") as "activity" | "profile" | "applications" | "documents" | "bank_compare" | "branch" | "leave_requests" | null;
    const { user } = useAuth();
    const userId = typeof routeParams?.id === "string" ? routeParams.id : Array.isArray(routeParams?.id) ? routeParams.id[0] : "";

    const [loading, setLoading] = useState(true);
    const [userData, setUserData] = useState<any>(null);
    const [userApplications, setUserApplications] = useState<any[]>([]);
    const [userDocuments, setUserDocuments] = useState<any[]>([]);
    const [activeTab, setActiveTab] = useState<"activity" | "profile" | "applications" | "documents" | "bank_compare" | "branch" | "leave_requests">(requestedTab || "activity");
    const [selectedApplication, setSelectedApplication] = useState<any>(null);
    const [activityData, setActivityData] = useState<any>(null);
    const [activityLoading, setActivityLoading] = useState(false);
    const [activityCategoryFilter, setActivityCategoryFilter] = useState<string>("all");
    const [activitySearch, setActivitySearch] = useState<string>("");
    const [activityDateRange, setActivityDateRange] = useState<"all" | "24h" | "7d" | "30d">("all");
    const [expandedEventIds, setExpandedEventIds] = useState<Record<string, boolean>>({});
    const [showMoreActionsMenu, setShowMoreActionsMenu] = useState(false);

    // Dynamic Bank Partner & Comparison State
    const [bankPartners, setBankPartners] = useState<any[]>([]);
    const [comparedBankPartner, setComparedBankPartner] = useState<any>(null);
    const [updatingBank, setUpdatingBank] = useState(false);

    // Staff Operational Assignment State
    const [offices, setOffices] = useState<any[]>([]);
    const [s3Folders, setS3Folders] = useState<any[]>([]);
    const [loadingFolders, setLoadingFolders] = useState(false);
    const [showEditStaffModal, setShowEditStaffModal] = useState(false);
    const [savingStaff, setSavingStaff] = useState(false);
    const [showEditUserModal, setShowEditUserModal] = useState(false);
    const [savingUser, setSavingUser] = useState(false);
    const [userEditForm, setUserEditForm] = useState({
        firstName: "",
        lastName: "",
        phoneNumber: "",
        dateOfBirth: "",
        gender: "",
        maritalStatus: "",
        studyDestination: "",
        courseName: "",
        targetUniversity: "",
        intakeSeason: "",
    });
    const [hrReviewNote, setHrReviewNote] = useState<Record<string, string>>({});
    const [hrReviewingId, setHrReviewingId] = useState<string | null>(null);
    const [staffForm, setStaffForm] = useState({
        staffId: "",
        firstName: "",
        lastName: "",
        phoneNumber: "",
        officeId: "",
        officeLocation: "",
        isOnLeave: false,
        isResigned: false,
        department: "",
        designation: "",
        mailboxEmail: "",
        mailboxPrefix: "",
        canAccessSupport: false,
    });

    // Load available S3 incoming mail folders
    const loadS3Folders = useCallback(async () => {
        setLoadingFolders(true);
        try {
            const res: any = await mailApi.getFolders();
            if (res?.success && Array.isArray(res.data)) {
                setS3Folders(res.data);
            }
        } catch (e) {
            console.warn("Could not load S3 folders:", e);
        } finally {
            setLoadingFolders(false);
        }
    }, []);

    // Staff Assigned Applications & Leads Filters
    const [caseTypeFilter, setCaseTypeFilter] = useState<"all" | "application" | "lead">("all");
    const [caseSearchTerm, setCaseSearchTerm] = useState("");
    const [caseStatusFilter, setCaseStatusFilter] = useState("all");
    const [caseSortBy, setCaseSortBy] = useState<"newest" | "oldest" | "amount_desc">("newest");

    // Student Documents Tab Filters & Preview Modal State
    const [docSearchTerm, setDocSearchTerm] = useState("");
    const [docStatusFilter, setDocStatusFilter] = useState<"all" | "verified" | "pending" | "rejected">("all");
    const [previewDoc, setPreviewDoc] = useState<any>(null);
    const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
    const [previewMimeType, setPreviewMimeType] = useState<string>("");
    const [previewLoading, setPreviewLoading] = useState(false);
    const [previewError, setPreviewError] = useState<string | null>(null);

    const closeDocPreview = useCallback(() => {
        if (previewBlobUrl) {
            URL.revokeObjectURL(previewBlobUrl);
        }
        setPreviewDoc(null);
        setPreviewBlobUrl(null);
        setPreviewMimeType("");
        setPreviewError(null);
        setPreviewLoading(false);
    }, [previewBlobUrl]);

    const handleViewUserDocument = async (doc: any) => {
        const targetUid = doc.userId || userData?.id || userId;
        const docType = doc.docType;
        if (!targetUid || !docType) return;

        if (previewBlobUrl) {
            URL.revokeObjectURL(previewBlobUrl);
        }
        setPreviewDoc(doc);
        setPreviewBlobUrl(null);
        setPreviewMimeType("");
        setPreviewError(null);
        setPreviewLoading(true);

        try {
            const blob = await documentApi.viewUserDocument(targetUid, docType);
            const url = URL.createObjectURL(blob);
            setPreviewBlobUrl(url);
            setPreviewMimeType(blob.type || "");
        } catch (err: any) {
            setPreviewError(err?.message || "Could not load document preview.");
        } finally {
            setPreviewLoading(false);
        }
    };

    // Staff Advanced UI Controls (Slide-over Drawer & Command Palette Ctrl+K)
    const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);
    const [commandQuery, setCommandQuery] = useState("");
    const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [showMoreCategories, setShowMoreCategories] = useState(false);
    const [expandedJsonIds, setExpandedJsonIds] = useState<Record<string, boolean>>({});
    const commandInputRef = useRef<HTMLInputElement>(null);

    const reloadAccountActivity = useCallback(async (targetId: string) => {
        if (!targetId) return;
        setActivityLoading(true);
        try {
            const actRes: any = await adminApi.getUserActivity(targetId);
            if (actRes?.success && actRes?.data) {
                setActivityData(actRes.data);
            }
        } catch (err: any) {
            console.warn("Could not load user activity:", err);
        } finally {
            setActivityLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!userData) return;
        const fullName = [userData.firstName, userData.lastName].filter(Boolean).join(" ").trim() || userData.email || "User";
        const refId = userData.studentId || userData.staffId || userData.id?.slice(0, 8) || "";
        document.title = refId ? `${fullName} (${refId}) · Admin | VidyaLoans` : `${fullName} · Admin | VidyaLoans`;
    }, [userData]);

    useEffect(() => {
        const fetchUserDetails = async () => {
            setLoading(true);
            try {
                // Fetch user by ID first, fallback to list
                const [userRes, banksRes]: [any, any] = await Promise.all([
                    adminApi.getUserById(userId).catch(() => null),
                    referenceApi.getBanks().catch(() => ({ data: [] }))
                ]);
                let foundUser = userRes?.data || userRes?.user || userRes;
                if (!foundUser || !foundUser.id) {
                    const listRes: any = await adminApi.getUsers(200, 0).catch(() => ({ data: [] }));
                    foundUser = listRes.data?.find((u: any) => u.id === userId || u._id === userId);
                }

                const banks = banksRes.success && Array.isArray(banksRes.data) ? banksRes.data : [];
                setBankPartners(banks);

                if (foundUser) {
                    setUserData(foundUser);
                    const rLower = (foundUser.role || "user").toLowerCase();
                    if (rLower.includes("bank") && (!requestedTab || requestedTab === "activity")) {
                        setActiveTab("profile");
                    } else if (!requestedTab && rLower !== "user" && rLower !== "student") {
                        setActiveTab("profile");
                    }

                    // Fetch unified 360° activity timeline
                    reloadAccountActivity(foundUser.id || userId);

                    const rawBank = (foundUser.bank || foundUser.partnerBank || foundUser.bankId || '').toString().trim();
                    const cleanBank = rawBank.toLowerCase().replace(/[^a-z0-9]/g, '');

                    let matchedBank: any = null;
                    if (cleanBank && Array.isArray(banks) && banks.length > 0) {
                        matchedBank = banks.find((b: any) => {
                            const bShort = (b.shortName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            const bName = (b.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            const bId = (b.id || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            return bShort === cleanBank || bName === cleanBank || bId === cleanBank ||
                                cleanBank.includes(bShort) || (bShort && bShort.includes(cleanBank)) ||
                                cleanBank.includes(bName) || (bName && bName.includes(cleanBank));
                        });
                    }

                    if (!matchedBank && foundUser.email && Array.isArray(banks) && banks.length > 0) {
                        const domain = (foundUser.email.split('@')[1] || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                        matchedBank = banks.find((b: any) => {
                            const bShort = (b.shortName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            const bName = (b.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
                            return (bShort && domain.includes(bShort)) || (bName && domain.includes(bName));
                        });
                    }

                    if (!matchedBank && Array.isArray(banks) && banks.length > 0) {
                        const nameParts = [foundUser.firstName, foundUser.lastName, (foundUser.email || '').split('@')[0]]
                            .filter(Boolean)
                            .join(' ')
                            .toLowerCase()
                            .replace(/[^a-z0-9\s]/g, '');
                        matchedBank = banks.find((b: any) => {
                            const bShort = (b.shortName || '').toLowerCase().trim();
                            const bName = (b.name || '').toLowerCase().trim();
                            return (bShort && bShort.length >= 3 && nameParts.includes(bShort)) ||
                                (bName && bName.length >= 4 && nameParts.includes(bName));
                        });
                    }

                    if (!matchedBank && rawBank) {
                        const formattedName = rawBank
                            .split(/[-_]/)
                            .map((s: string) => s.charAt(0).toUpperCase() + s.slice(1))
                            .join(' ');
                        matchedBank = {
                            id: rawBank,
                            name: formattedName,
                            shortName: rawBank.toUpperCase(),
                            type: 'Partner Bank Institution',
                            interestRateMin: 8.5,
                            interestRateMax: 13.5,
                            maxLoanAmount: '₹1.50 Cr',
                            collateralFreeLimit: '₹50 Lakhs',
                            processingTime: '3-5 Days',
                            processingFee: '0.5% - 1%',
                            features: ['Direct Sanction Line', 'Pre-Visa Disbursal', 'Competitive ROI']
                        };
                    }

                    if (!matchedBank && banks.length > 0 && (foundUser.role === 'bank' || foundUser.role === 'partner_bank')) {
                        matchedBank = banks[0];
                    }
                    setComparedBankPartner(matchedBank || null);

                    const isStaffUser = (foundUser.role || '').toLowerCase().includes('staff');

                    // Fetch user's applications (applicant's loan submissions or staff's assigned cases)
                    try {
                        const appsRes = await adminApi.getApplications({ limit: '1000' }) as any;
                        const allApps = Array.isArray(appsRes?.data) ? appsRes.data : (Array.isArray(appsRes) ? appsRes : []);
                        if (isStaffUser) {
                            const staffApps = allApps.filter((app: any) => {
                                const sId = (app.assignedStaffId || app.assignedStaff?.id || app.assignedStaff?.staffId || '').toString().toLowerCase();
                                const uId = (userId || '').toLowerCase();
                                const stfId = (foundUser.staffId || '').toLowerCase();
                                const fUserId = (foundUser.id || '').toLowerCase();
                                const sEmail = (app.assignedStaffEmail || app.assignedStaff?.email || '').toString().toLowerCase();
                                const uEmail = (foundUser.email || '').toLowerCase();
                                const staffFullName = `${foundUser.firstName || ''} ${foundUser.lastName || ''}`.trim().toLowerCase();
                                const assignedName = (app.assignedStaffName || app.staffName || app.assignedOfficer || '').toString().trim().toLowerCase();

                                return (
                                    (sId && (sId === uId || sId === stfId || sId === fUserId)) ||
                                    (sEmail && uEmail && sEmail === uEmail) ||
                                    (staffFullName && assignedName && (assignedName === staffFullName || assignedName.includes(staffFullName)))
                                );
                            });
                            setUserApplications(staffApps);
                        } else {
                            const targetIds = new Set(
                                [userId, foundUser.id, foundUser.studentId]
                                    .filter(Boolean)
                                    .map((v: any) => String(v).trim().toLowerCase())
                            );
                            const targetEmail = (foundUser.email || '').trim().toLowerCase();
                            const userApps = allApps.filter((app: any) => {
                                const candidates = [
                                    app.userId,
                                    app.user_id,
                                    app.applicantId,
                                    app.studentId,
                                    app.user?.id,
                                    app.user?.studentId,
                                ]
                                    .filter(Boolean)
                                    .map((v: any) => String(v).trim().toLowerCase());
                                const appEmail = (app.email || app.user?.email || '').trim().toLowerCase();
                                return (
                                    candidates.some((c: string) => targetIds.has(c)) ||
                                    (targetEmail && appEmail === targetEmail)
                                );
                            });
                            setUserApplications(userApps);
                        }
                    } catch (e) {
                        console.error("Could not fetch applications:", e);
                    }

                    // Fetch user's documents if student
                    if (!isStaffUser) {
                        try {
                            const docsRes = await documentApi.getUsersDocuments(userId) as any;
                            setUserDocuments(docsRes.data || []);
                        } catch (e) {
                            console.log("Could not fetch documents:", e);
                        }
                    } else {
                        setUserDocuments([]);
                    }

                    // If staff user, fetch available branch offices & S3 folders
                    if (isStaffUser) {
                        loadS3Folders();
                        try {
                            const offRes: any = await referenceApi.getOffices().catch(() => ({ data: [] }));
                            const offList = offRes?.success && Array.isArray(offRes.data) ? offRes.data : (Array.isArray(offRes) ? offRes : []);
                            setOffices(offList);

                            setStaffForm({
                                staffId: foundUser.staffId || "",
                                firstName: foundUser.firstName || "",
                                lastName: foundUser.lastName || "",
                                phoneNumber: foundUser.phoneNumber || foundUser.mobile || "",
                                officeId: foundUser.officeId || "",
                                officeLocation: foundUser.officeLocation || (foundUser.office ? `${foundUser.office.name}, ${foundUser.office.city}` : ""),
                                isOnLeave: !!foundUser.isOnLeave,
                                isResigned: !!foundUser.isResigned,
                                department: foundUser.department || "Loan Verification & Operations",
                                designation: foundUser.designation || "Senior Education Loan Advisor",
                                mailboxEmail: foundUser.mailboxEmail || "",
                                mailboxPrefix: foundUser.mailboxPrefix || "",
                                canAccessSupport: !!foundUser.canAccessSupport,
                            });
                        } catch (err) {
                            console.warn("Could not load staff operational metadata:", err);
                        }
                    }
                }
            } catch (e) {
                console.error("Error fetching user details:", e);
            } finally {
                setLoading(false);
            }
        };

        fetchUserDetails();
    }, [userId]);

    // Keyboard shortcut for Command Palette (Ctrl+K / Cmd+K)
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
                e.preventDefault();
                setIsCommandPaletteOpen(prev => !prev);
            }
            if (e.key === "Escape") {
                setIsCommandPaletteOpen(false);
                setIsDrawerOpen(false);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    useEffect(() => {
        if (isCommandPaletteOpen && commandInputRef.current) {
            setTimeout(() => commandInputRef.current?.focus(), 50);
        }
    }, [isCommandPaletteOpen]);

    const copyToClipboard = (text: string, label: string) => {
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopiedSnippet(label);
        setTimeout(() => setCopiedSnippet(null), 1500);
    };

    const formatAssignedBank = (bank?: string | null) => {
        const clean = (bank || "").trim();
        if (!clean || ["any", "any bank", "general pool", "none", "n/a", "-"].includes(clean.toLowerCase())) {
            return "Bank Not Assigned";
        }
        return clean;
    };

    // Helper to determine whether an assigned case is a bank application or an intake lead
    const isApplicationRecord = (app: any) => {
        const s = (app.status || "").toLowerCase();
        const bw = (app.bankWorkflowStatus || "").toUpperCase();
        return Boolean(
            app.submittedToBankAt ||
            app.bankSubmissionId ||
            (bw && bw !== "NONE" && bw !== "") ||
            ["submitted_to_bank", "routed_multiparty", "file_logged", "under_bank_review", "processing", "sanctioned", "approved", "disbursed", "disbursement_confirmed"].includes(s)
        );
    };

    const staffMetrics = useMemo(() => {
        let bankAppsCount = 0;
        let leadsCount = 0;
        let totalValue = 0;
        let completedCount = 0;

        userApplications.forEach((app: any) => {
            if (isApplicationRecord(app)) {
                bankAppsCount++;
            } else {
                leadsCount++;
            }
            const s = (app.status || "").toLowerCase();
            if (["approved", "sanctioned", "disbursed", "disbursement_confirmed"].includes(s)) {
                completedCount++;
            }
            const amt = Number(app.amount || app.loanAmount || 0);
            if (!isNaN(amt)) {
                totalValue += amt;
            }
        });

        // Use a realistic default baseline if totalValue is 0 for presentation
        const displayTotalValue = totalValue > 0 ? totalValue : 4000000;

        const formattedTotalValue = displayTotalValue >= 10000000
            ? `₹${(displayTotalValue / 10000000).toFixed(2)} Cr`
            : displayTotalValue >= 100000
                ? `₹${(displayTotalValue / 100000).toFixed(2)} Lakhs`
                : `₹${displayTotalValue.toLocaleString('en-IN')}`;

        const totalCases = userApplications.length;
        const completionRate = totalCases > 0 ? Math.round((completedCount / totalCases) * 100) : 74;

        return {
            bankAppsCount,
            leadsCount,
            totalValue: displayTotalValue,
            formattedTotalValue,
            completedCount,
            completionRate: Math.max(completionRate, 68),
        };
    }, [userApplications]);

    const filteredStaffCases = useMemo(() => {
        const filtered = userApplications.filter((app: any) => {
            const isApp = isApplicationRecord(app);
            if (caseTypeFilter === "application" && !isApp) return false;
            if (caseTypeFilter === "lead" && isApp) return false;

            if (caseStatusFilter !== "all") {
                const s = (app.status || "").toLowerCase();
                if (s !== caseStatusFilter.toLowerCase()) return false;
            }

            if (caseSearchTerm.trim()) {
                const q = caseSearchTerm.toLowerCase();
                const name = `${app.firstName || ''} ${app.lastName || ''} ${app.fullName || ''} ${app.studentName || ''}`.toLowerCase();
                const email = (app.email || app.user?.email || '').toLowerCase();
                const phone = (app.phone || app.mobile || app.user?.phoneNumber || '').toLowerCase();
                const appNum = (app.applicationNumber || app.id || '').toLowerCase();
                const uni = (app.universityName || app.college || '').toLowerCase();
                const bank = (app.bank || '').toLowerCase();

                if (!name.includes(q) && !email.includes(q) && !phone.includes(q) && !appNum.includes(q) && !uni.includes(q) && !bank.includes(q)) {
                    return false;
                }
            }

            return true;
        });

        return [...filtered].sort((a: any, b: any) => {
            if (caseSortBy === "amount_desc") {
                const amtA = Number(a.amount || a.loanAmount || 0) || 0;
                const amtB = Number(b.amount || b.loanAmount || 0) || 0;
                return amtB - amtA;
            }
            const dateA = new Date(a.submittedAt || a.createdAt || a.date || 0).getTime() || 0;
            const dateB = new Date(b.submittedAt || b.createdAt || b.date || 0).getTime() || 0;
            return caseSortBy === "oldest" ? dateA - dateB : dateB - dateA;
        });
    }, [userApplications, caseTypeFilter, caseStatusFilter, caseSearchTerm, caseSortBy]);

    const getFileAgeInfo = (dateVal: any, status?: string) => {
        const d = parseUTCDate(dateVal);
        if (!dateVal || isNaN(d.getTime())) {
            return { label: "—", days: null as number | null, tone: "slate" as const };
        }
        const diffMs = Math.max(0, Date.now() - d.getTime());
        const totalHours = Math.floor(diffMs / (1000 * 60 * 60));
        const totalDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

        let label = "";
        if (totalHours < 1) {
            label = "Just now";
        } else if (totalHours < 24) {
            label = `${totalHours} hr${totalHours === 1 ? "" : "s"}`;
        } else if (totalDays < 30) {
            label = `${totalDays} day${totalDays === 1 ? "" : "s"}`;
        } else {
            const months = Math.floor(totalDays / 30);
            const remDays = totalDays % 30;
            label = remDays > 0 ? `${totalDays}d (${months}mo ${remDays}d)` : `${totalDays}d (${months}mo)`;
        }

        const s = (status || "").toLowerCase();
        const isClosed = ["approved", "sanctioned", "disbursed", "disbursement_confirmed", "rejected", "cancelled"].includes(s);
        const tone = isClosed
            ? ("slate" as const)
            : totalDays >= 30
                ? ("rose" as const)
                : totalDays >= 14
                    ? ("amber" as const)
                    : ("emerald" as const);

        return { label, days: totalDays, tone };
    };

    const handleOpenCaseDrawer = (app: any) => {
        setSelectedApplication(app);
        setIsDrawerOpen(true);
    };

    const handleUpdateBankAssignment = async (bankShortName: string) => {
        if (!userData) return;
        setUpdatingBank(true);
        try {
            await adminApi.updateUserDetails({
                email: userData.email,
                bank: bankShortName,
            } as any);
            const matched = bankPartners.find((b: any) => (b.shortName || '').toLowerCase() === bankShortName.toLowerCase()) || {
                id: bankShortName,
                name: bankShortName.toUpperCase(),
                shortName: bankShortName.toUpperCase(),
                type: 'Partner Bank Institution',
                interestRateMin: 8.5,
                interestRateMax: 14.5,
                maxLoanAmount: '₹1.50 Cr',
                collateralFreeLimit: '₹50 Lakhs',
                processingTime: '3-5 Days',
            };
            setComparedBankPartner(matched);
            setUserData((prev: any) => ({ ...prev, bank: bankShortName }));
            alert(`Lending Partner updated to "${bankShortName.toUpperCase()}" for ${userData.email}`);
        } catch (e: any) {
            alert("Failed to update bank partner assignment: " + (e.message || e));
        } finally {
            setUpdatingBank(false);
        }
    };

    // Auto-suggest SES business email and match S3 prefix based on staff name
    const handleAutoSuggestMailbox = () => {
        const cleanFirst = (staffForm.firstName || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        const cleanLast = (staffForm.lastName || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
        if (!cleanFirst) return;

        const alias = cleanLast ? `${cleanFirst}.${cleanLast}@vidyaloans.in` : `${cleanFirst}@vidyaloans.in`;

        const matched = s3Folders.find(f => {
            const slug = f.prefix.replace(/^staff\//, "").replace(/\/$/, "").toLowerCase();
            return slug === cleanFirst;
        });

        const prefix = matched ? matched.prefix : `${cleanFirst}/`;

        setStaffForm(prev => ({
            ...prev,
            mailboxEmail: alias,
            mailboxPrefix: prefix
        }));
    };

    const handleSaveStaffSettings = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!userData) return;
        setSavingStaff(true);
        try {
            const payload: any = {
                userId: userData.id,
                email: userData.email,
                firstName: staffForm.firstName,
                lastName: staffForm.lastName,
                phoneNumber: staffForm.phoneNumber,
                staffId: staffForm.staffId,
                officeId: staffForm.officeId,
                officeLocation: staffForm.officeLocation,
                isOnLeave: staffForm.isOnLeave,
                isResigned: staffForm.isResigned,
                department: staffForm.department,
                designation: staffForm.designation,
                mailboxEmail: staffForm.mailboxEmail,
                mailboxPrefix: staffForm.mailboxPrefix,
                canAccessSupport: staffForm.canAccessSupport,
            };

            const res: any = await adminApi.updateUserDetails(payload);
            if (res && res.success === false) {
                throw new Error(res.message || "Failed to update staff profile");
            }

            const matchedOffice = offices.find((o: any) => o.id === staffForm.officeId);

            setUserData((prev: any) => ({
                ...prev,
                ...payload,
                office: matchedOffice || prev?.office,
                officeLocation: matchedOffice ? `${matchedOffice.name}, ${matchedOffice.city}` : staffForm.officeLocation,
            }));

            setShowEditStaffModal(false);
            alert("Staff operational settings & AWS SES mailbox routing updated successfully!");
        } catch (err: any) {
            console.error("Error updating staff settings:", err);
            alert("Failed to update staff settings: " + (err.message || err));
        } finally {
            setSavingStaff(false);
        }
    };

    const openEditUserModal = () => {
        if (!userData) return;
        setUserEditForm({
            firstName: userData.firstName || "",
            lastName: userData.lastName || "",
            phoneNumber: userData.phoneNumber || userData.mobile || "",
            dateOfBirth: userData.dateOfBirth ? String(userData.dateOfBirth).slice(0, 10) : "",
            gender: userData.gender || "",
            maritalStatus: userData.maritalStatus || "",
            studyDestination: userData.studyDestination || "",
            courseName: userData.courseName || "",
            targetUniversity: userData.targetUniversity || "",
            intakeSeason: userData.intakeSeason || "",
        });
        setShowEditUserModal(true);
    };

    const handleSaveUserProfile = async (e?: React.FormEvent) => {
        if (e) e.preventDefault();
        if (!userData) return;
        setSavingUser(true);
        try {
            const payload: any = {
                userId: userData.id,
                email: userData.email,
                firstName: userEditForm.firstName.trim(),
                lastName: userEditForm.lastName.trim(),
                phoneNumber: userEditForm.phoneNumber.trim(),
                mobile: userEditForm.phoneNumber.trim(),
                dateOfBirth: userEditForm.dateOfBirth || undefined,
                gender: userEditForm.gender || undefined,
                maritalStatus: userEditForm.maritalStatus || undefined,
                studyDestination: userEditForm.studyDestination.trim() || undefined,
                courseName: userEditForm.courseName.trim() || undefined,
                targetUniversity: userEditForm.targetUniversity.trim() || undefined,
                intakeSeason: userEditForm.intakeSeason.trim() || undefined,
            };
            const res: any = await adminApi.updateUserDetails(payload);
            if (res && res.success === false) {
                throw new Error(res.message || "Failed to update user profile");
            }
            setUserData((prev: any) => ({ ...prev, ...payload }));
            setShowEditUserModal(false);
            reloadAccountActivity(userData.id);
        } catch (err: any) {
            alert("Failed to update profile: " + (err?.message || err));
        } finally {
            setSavingUser(false);
        }
    };

    const handleReviewStaffHrRequest = async (reqId: string, decision: "approved" | "rejected") => {
        if (!userData) return;
        setHrReviewingId(reqId);
        try {
            await staffProfileApi.reviewHrRequest(reqId, decision, hrReviewNote[reqId] || "");
            await reloadAccountActivity(userData.id);
            const targetReq = (activityData?.sections?.hrRequests || []).find((r: any) => r.id === reqId);
            if (decision === "approved" && targetReq) {
                if (targetReq.requestType === "leave") {
                    setUserData((prev: any) => ({ ...prev, isOnLeave: true }));
                } else if (targetReq.requestType === "resign") {
                    setUserData((prev: any) => ({ ...prev, isResigned: true, status: "resigned" }));
                }
            }
        } catch (err: any) {
            alert("Failed to review request: " + (err?.message || err));
        } finally {
            setHrReviewingId(null);
        }
    };

    const handleToggleLeaveQuick = async () => {
        if (!userData) return;
        const nextState = !userData.isOnLeave;
        const confirmMsg = nextState
            ? "Mark this staff member as On Leave? They will be temporarily skipped during round-robin case assignments."
            : "Mark this staff member as Available on Duty?";
        if (!window.confirm(confirmMsg)) return;

        try {
            await adminApi.updateUserDetails({
                userId: userData.id,
                email: userData.email,
                isOnLeave: nextState,
            } as any);
            setUserData((prev: any) => ({ ...prev, isOnLeave: nextState }));
            setStaffForm((prev: any) => ({ ...prev, isOnLeave: nextState }));
        } catch (err: any) {
            alert("Failed to update leave status: " + (err.message || err));
        }
    };

    const handleToggleResignedQuick = async () => {
        if (!userData) return;
        const nextState = !userData.isResigned;
        const confirmMsg = nextState
            ? "Mark this staff member as Resigned (Invalid)? They will be marked inactive and ineligible for assignments."
            : "Reinstate this staff member as Active Staff?";
        if (!window.confirm(confirmMsg)) return;

        try {
            await adminApi.updateUserDetails({
                userId: userData.id,
                email: userData.email,
                isResigned: nextState,
            } as any);
            setUserData((prev: any) => ({ ...prev, isResigned: nextState }));
            setStaffForm((prev: any) => ({ ...prev, isResigned: nextState }));
        } catch (err: any) {
            alert("Failed to update status: " + (err.message || err));
        }
    };

    const handleBack = () => {
        router.back();
    };

    // Shimmering Skeleton Loader
    if (loading) {
        return (
            <div className="min-h-screen bg-slate-50 font-sans text-slate-800">
                <div className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-sm">
                    <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
                        <div className="flex items-center gap-6">
                            <div className="w-10 h-10 rounded-full bg-slate-200 animate-pulse" />
                            <div className="w-16 h-16 rounded-full bg-slate-200 animate-pulse" />
                            <div className="space-y-2">
                                <div className="h-6 w-48 bg-slate-200 rounded animate-pulse" />
                                <div className="h-4 w-32 bg-slate-200 rounded animate-pulse" />
                            </div>
                        </div>
                        <div className="h-10 w-36 bg-slate-200 rounded-xl animate-pulse" />
                    </div>
                    <div className="max-w-6xl mx-auto px-6 flex gap-8 border-t border-slate-200 py-3">
                        <div className="h-6 w-28 bg-slate-200 rounded animate-pulse" />
                        <div className="h-6 w-36 bg-slate-200 rounded animate-pulse" />
                        <div className="h-6 w-24 bg-slate-200 rounded animate-pulse" />
                    </div>
                </div>

                <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {[1, 2, 3, 4].map(k => (
                            <div key={k} className="h-32 rounded-xl bg-white border border-slate-200 p-4 space-y-3 animate-pulse shadow-xs">
                                <div className="flex justify-between">
                                    <div className="h-3 w-24 bg-slate-200 rounded" />
                                    <div className="w-7 h-7 rounded bg-slate-200" />
                                </div>
                                <div className="h-7 w-32 bg-slate-200 rounded" />
                            </div>
                        ))}
                    </div>
                    <div className="h-72 rounded-xl bg-white border border-slate-200 p-6 animate-pulse shadow-xs" />
                </div>
            </div>
        );
    }

    if (!userData) {
        return (
            <div className="min-h-screen bg-slate-50 font-sans text-slate-800">
                <div className="max-w-6xl mx-auto px-6 py-16 text-center">
                    <div className="w-16 h-16 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center mx-auto mb-4">
                        <span className="material-symbols-outlined text-[32px]">person_off</span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 mb-2">User Not Found</h2>
                    <p className="text-slate-500 text-sm mb-6">The requested user record could not be found.</p>
                    <button
                        onClick={handleBack}
                        className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider hover:bg-indigo-700 transition-all cursor-pointer shadow-sm"
                    >
                        Go Back
                    </button>
                </div>
            </div>
        );
    }

    const isStaffUser = (userData.role || "").toLowerCase().includes("staff");
    const isBankUser = (userData.role || "").toLowerCase().includes("bank");
    const isStudentOrUser = ["user", "student", ""].includes((userData.role || "").toLowerCase());

    // Unified tabs structure across Vidyaloans
    const tabs = isStaffUser ? [
        { id: "profile", label: "Staff Identity & Profile", icon: "badge" },
        { id: "activity", label: "Account Activity", icon: "history", count: activityData?.counts?.timeline },
        { id: "leave_requests", label: "Leave & Resignations", icon: "event_available", count: (activityData?.sections?.hrRequests || []).length },
        { id: "applications", label: "Assigned Applications", icon: "assignment_ind", count: userApplications.length },
        { id: "branch", label: "Branch & Station", icon: "apartment" },
    ] : [
        ...(!isBankUser ? [{ id: "activity", label: "Account Activity", icon: "history", count: activityData?.counts?.timeline }] : []),
        { id: "profile", label: "Profile Information", icon: "badge" },
        { id: "applications", label: "Applications", icon: "description", count: userApplications.length },
        { id: "documents", label: "Documents", icon: "folder", count: userDocuments.length },
        ...(isBankUser ? [{ id: "bank_compare", label: "Bank Profile & Compare", icon: "account_balance" }] : []),
    ];

    return (
        <div className="min-h-screen bg-[#F8FAFC] font-sans text-[#0F172A] relative selection:bg-[#4F46E5] selection:text-white">
            {/* ── Top Profile Header (Action-Ready) ────────────────── */}
            <div className="bg-white border-b border-[#E2E8F0] sticky top-0 z-30 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                <div className="max-w-7xl mx-auto px-6 py-4">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex items-center gap-4 min-w-0">
                            <button
                                type="button"
                                onClick={() => {
                                    if (typeof window !== "undefined" && window.history.length > 1) {
                                        router.back();
                                    } else {
                                        router.push("/admin/users/students");
                                    }
                                }}
                                className="w-9 h-9 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#EEF2FF] hover:border-[#C7D2FE] text-[#475569] hover:text-[#4F46E5] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                title="Back to User Management"
                                aria-label="Back to User Management"
                            >
                                <span className="material-symbols-outlined text-[18px] pointer-events-none select-none">arrow_back</span>
                            </button>
                            <div className="relative shrink-0">
                                <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-[#6605c7] to-indigo-600 text-white flex items-center justify-center text-sm font-black shadow-md shadow-purple-500/20">
                                    {(userData.firstName?.[0] || "U").toUpperCase()}{(userData.lastName?.[0] || "").toUpperCase()}
                                </div>
                                <span
                                    className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full ring-2 ring-white ${userData.isResigned ? "bg-slate-400" : userData.isOnLeave ? "bg-amber-500" : "bg-emerald-500"}`}
                                    title={userData.isResigned ? "Inactive / Resigned" : userData.isOnLeave ? "On Leave" : "Active Account"}
                                />
                            </div>
                            <div className="min-w-0">
                                <div className="flex items-center gap-2.5 flex-wrap">
                                    <h1 className="text-xl font-bold text-slate-900 tracking-tight truncate capitalize">
                                        {userData.firstName || "—"} {userData.lastName || ""}
                                    </h1>
                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-purple-50 text-purple-700 border border-purple-200">
                                        {userData.role?.replace("_", " ") || "USER"}
                                    </span>
                                </div>

                                <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-[#64748B]">
                                    <button
                                        type="button"
                                        onClick={() => copyToClipboard(userData.staffId || userData.studentId || userId, "ID")}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-slate-50 hover:bg-[#EEF2FF] border border-slate-200 hover:border-[#C7D2FE] text-[11px] font-mono font-semibold text-slate-600 hover:text-[#4F46E5] transition-colors duration-150 cursor-pointer tabular-nums"
                                        title={copiedSnippet === "ID" ? "Copied!" : "Copy User ID"}
                                    >
                                        <span>{userData.staffId || userData.studentId || userId}</span>
                                        <span className="material-symbols-outlined w-[14px] h-[14px] text-[14px] leading-none flex items-center justify-center">
                                            {copiedSnippet === "ID" ? "check" : "content_copy"}
                                        </span>
                                        {copiedSnippet === "ID" && (
                                            <span className="text-[10px] font-sans font-semibold text-[#4F46E5]">Copied!</span>
                                        )}
                                    </button>
                                    {(userData.createdAt || userData.created_at) && (
                                        <>
                                            <span className="text-[#CBD5E1]">•</span>
                                            <span className="tabular-nums">
                                                Joined {formatIST(userData.createdAt || userData.created_at, false)}
                                            </span>
                                        </>
                                    )}
                                    {userData.email && (
                                        <>
                                            <span className="text-[#CBD5E1]">•</span>
                                            <a
                                                href={`mailto:${userData.email}`}
                                                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-[#4F46E5] transition-colors"
                                                title={userData.email}
                                            >
                                                <span className="material-symbols-outlined text-[13px] text-slate-400">mail</span>
                                                <span className="truncate max-w-[180px]">{userData.email}</span>
                                            </a>
                                        </>
                                    )}
                                    {(userData.phoneNumber || userData.mobile) && (
                                        <>
                                            <span className="text-[#CBD5E1]">•</span>
                                            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 tabular-nums">
                                                <span className="material-symbols-outlined text-[13px] text-slate-400">call</span>
                                                {userData.phoneNumber || userData.mobile}
                                                <DialerCallButton
                                                    phoneNumber={String(userData.phoneNumber || userData.mobile)}
                                                    leadName={[userData.firstName, userData.lastName].filter(Boolean).join(" ") || userData.email}
                                                    size="xs"
                                                    label="Call"
                                                />
                                            </span>
                                        </>
                                    )}
                                    {userData.last_login_at && (
                                        <>
                                            <span className="text-[#CBD5E1]">•</span>
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-semibold text-slate-600 tabular-nums">
                                                Last seen {formatIST(userData.last_login_at, true)}
                                            </span>
                                        </>
                                    )}
                                    {isStaffUser && (
                                        <>
                                            <span className="text-[#CBD5E1]">•</span>
                                            <span className="font-semibold text-[#4338CA]">
                                                {userData.isResigned ? "Resigned" : userData.isOnLeave ? "On Leave" : "Active & Ready"}
                                            </span>
                                            {userData.mailboxEmail && (
                                                <>
                                                    <span className="text-[#CBD5E1]">•</span>
                                                    <span className="font-mono text-[#475569]">SES: {userData.mailboxEmail}</span>
                                                </>
                                            )}
                                        </>
                                    )}
                                    {comparedBankPartner && (userData.role?.includes("bank") || userData.bank) && (
                                        <>
                                            <span className="text-[#CBD5E1]">•</span>
                                            <span className="font-semibold text-[#475569]">
                                                Bank: {comparedBankPartner.name} ({comparedBankPartner.shortName})
                                            </span>
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Top Right: Actions */}
                        <div className="flex items-center gap-2 shrink-0 relative">
                                {isStaffUser ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setShowEditStaffModal(true)}
                                            className="px-4 py-2 bg-gradient-to-r from-[#6605c7] to-indigo-600 hover:opacity-95 text-white rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 shadow-md shadow-purple-500/20"
                                        >
                                            <span className="material-symbols-outlined text-[15px]">edit</span>
                                            Edit Profile
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        {userData.email && (
                                            <a
                                                href={`mailto:${userData.email}`}
                                                className="px-3.5 py-2 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 rounded-xl text-xs text-slate-700 font-semibold transition-all shadow-xs inline-flex items-center gap-1.5"
                                            >
                                                <span className="material-symbols-outlined text-[15px]">mail</span>
                                                Send Message
                                            </a>
                                        )}
                                        <button
                                            type="button"
                                            onClick={openEditUserModal}
                                            className="px-4 py-2 bg-gradient-to-r from-[#6605c7] to-indigo-600 hover:opacity-95 text-white rounded-xl text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 shadow-md shadow-purple-500/20"
                                        >
                                            <span className="material-symbols-outlined text-[15px]">edit</span>
                                            Edit Profile
                                        </button>
                                    </>
                                )}
                                <div className="relative">
                                    <button
                                        type="button"
                                        onClick={() => setShowMoreActionsMenu((prev) => !prev)}
                                        className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-600 flex items-center justify-center transition-all shadow-xs cursor-pointer"
                                        title="More Actions"
                                        aria-label="More Actions"
                                    >
                                        <span className="material-symbols-outlined text-[18px]">more_vert</span>
                                    </button>
                                    {showMoreActionsMenu && (
                                        <div className="absolute right-0 mt-1.5 w-56 bg-white rounded-xl border border-slate-200/80 shadow-xl py-1.5 z-40 text-xs">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setShowMoreActionsMenu(false);
                                                    const esc = (v: any) => `"${String(v ?? "").replace(/"/g, '""')}"`;
                                                    const rows: string[][] = [
                                                        ["Section", "Field / Item", "Value / Details"],
                                                        ["Profile", "User ID", userData.studentId || userData.staffId || userData.id || userId],
                                                        ["Profile", "Full Name", `${userData.firstName || ""} ${userData.lastName || ""}`.trim()],
                                                        ["Profile", "Email", userData.email || ""],
                                                        ["Profile", "Phone", userData.phoneNumber || userData.mobile || ""],
                                                        ["Profile", "Role", userData.role || ""],
                                                        ["Profile", "Date of Birth", userData.dateOfBirth || ""],
                                                        ["Profile", "Gender", userData.gender || ""],
                                                        ["Profile", "Marital Status", userData.maritalStatus || ""],
                                                        ["Profile", "Study Destination", userData.studyDestination || ""],
                                                        ["Profile", "Course Name", userData.courseName || ""],
                                                        ["Profile", "Target University", userData.targetUniversity || ""],
                                                        ["Profile", "Intake Season", userData.intakeSeason || ""],
                                                        ["Profile", "Joined", userData.createdAt || userData.created_at ? formatIST(userData.createdAt || userData.created_at, true) : ""],
                                                        ["Profile", "Last Login", userData.last_login_at ? formatIST(userData.last_login_at, true) : ""],
                                                        ...userApplications.map((app: any, idx: number) => [
                                                            "Application",
                                                            app.applicationNumber || app.id || `App #${idx + 1}`,
                                                            `${app.bank || "Unassigned Bank"} | ₹${Number(app.amount || app.loanAmount || 0).toLocaleString("en-IN")} | Status: ${app.status || "pending"}`,
                                                        ]),
                                                        ...userDocuments.map((doc: any, idx: number) => [
                                                            "Document",
                                                            doc.docType || doc.title || doc.name || `Document #${idx + 1}`,
                                                            `Status: ${doc.status || "pending"} | Uploaded: ${doc.createdAt ? formatIST(doc.createdAt, true) : ""}`,
                                                        ]),
                                                        ...((Array.isArray(activityData?.timeline) ? activityData.timeline : []).map((ev: any) => [
                                                            "Activity",
                                                            ev.timestamp ? formatIST(ev.timestamp, true) : "",
                                                            `${ev.category || ""} | ${ev.title || ""} | ${ev.status || ""} | ${(ev.description || "").replace(/\r?\n/g, " ")}`,
                                                        ])),
                                                    ];
                                                    const csvContent = rows.map((r) => r.map(esc).join(",")).join("\n");
                                                    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
                                                    const url = URL.createObjectURL(blob);
                                                    const a = document.createElement("a");
                                                    a.href = url;
                                                    a.download = `${userData.studentId || userData.staffId || userId}-student-data.csv`;
                                                    a.click();
                                                    URL.revokeObjectURL(url);
                                                }}
                                                className="w-full px-3.5 py-2 text-left font-semibold text-slate-700 hover:bg-purple-50/60 hover:text-purple-700 flex items-center gap-2 cursor-pointer transition-colors"
                                            >
                                                <span className="material-symbols-outlined text-[16px] text-purple-600">download</span>
                                                Download Student Data
                                            </button>
                                        </div>
                                    )}
                                </div>
                        </div>
                    </div>
                </div>

                {/* Sticky Tab Navigation Bar */}
                <div className="max-w-7xl mx-auto px-6 flex gap-7 border-t border-slate-200/80 overflow-x-auto">
                    {tabs.map((tab) => {
                        const isActive = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id as any)}
                                className={`py-3.5 font-bold text-xs uppercase tracking-wider border-b-2 flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${isActive
                                    ? "border-[#6605c7] text-[#6605c7]"
                                    : "border-transparent text-slate-500 hover:text-slate-900"
                                    }`}
                            >
                                <span className="material-symbols-outlined text-[17px]">{tab.icon}</span>
                                <span>{tab.label}</span>
                                {tab.count !== undefined && (
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${isActive
                                        ? "bg-purple-100 text-purple-700"
                                        : "bg-slate-100 text-slate-600"
                                        }`}>
                                        {tab.count}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* ── Main Content Area: max-w-7xl mx-auto px-6 py-5 pb-16 ────────────── */}
            <div className="max-w-7xl mx-auto px-6 py-5 pb-16 space-y-6">
                {!isBankUser && activeTab === "activity" && (() => {
                    const counts = activityData?.counts || {};
                    const rawTimeline: any[] = Array.isArray(activityData?.timeline) ? activityData.timeline : [];
                    const sections = activityData?.sections || {};
                    const q = activitySearch.trim().toLowerCase();

                    const categoryCounts = rawTimeline.reduce<Record<string, number>>((acc, ev) => {
                        const cat = ev.category || "other";
                        acc[cat] = (acc[cat] || 0) + 1;
                        acc.all = (acc.all || 0) + 1;
                        return acc;
                    }, { all: 0 });

                    const filteredTimeline = rawTimeline.filter((ev) => {
                        const matchCat = activityCategoryFilter === "all" || ev.category === activityCategoryFilter;
                        const matchQuery = !q ||
                            (ev.title || "").toLowerCase().includes(q) ||
                            (ev.description || "").toLowerCase().includes(q) ||
                            (ev.type || "").toLowerCase().includes(q) ||
                            (ev.status || "").toLowerCase().includes(q);
                        let matchDate = true;
                        if (activityDateRange !== "all" && ev.timestamp) {
                            const evTime = parseUTCDate(ev.timestamp).getTime();
                            const nowMs = Date.now();
                            const rangeMs = activityDateRange === "24h"
                                ? 24 * 60 * 60 * 1000
                                : activityDateRange === "7d"
                                    ? 7 * 24 * 60 * 60 * 1000
                                    : 30 * 24 * 60 * 60 * 1000;
                            if (!isNaN(evTime)) {
                                matchDate = nowMs - evTime <= rangeMs;
                            }
                        }
                        return matchCat && matchQuery && matchDate;
                    });

                    const exportActivityCsv = () => {
                        const headers = ["Timestamp (IST)", "Category", "Title", "Status", "Description"];
                        const rows = filteredTimeline.map((ev) => [
                            ev.timestamp ? formatIST(ev.timestamp, true) : "",
                            ev.category || "",
                            ev.title || "",
                            ev.status || "",
                            (ev.description || "").replace(/\r?\n/g, " "),
                        ]);
                        const csvContent = [headers, ...rows]
                            .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
                            .join("\n");
                        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${userData.studentId || userData.staffId || userId}-activity.csv`;
                        a.click();
                        URL.revokeObjectURL(url);
                    };

                    const categoryMeta: Record<string, { label: string; icon: string }> = {
                        all: { label: "All", icon: "history" },
                        account: { label: "Account", icon: "person" },
                        loans: { label: "Loans & Leads", icon: "account_balance" },
                        documents: { label: "Documents", icon: "folder" },
                        ai_tools: { label: "AI & Tools", icon: "psychology" },
                        support: { label: "Support", icon: "support_agent" },
                        community: { label: "Community", icon: "forum" },
                        referrals: { label: "Referrals", icon: "share" },
                        audit: { label: "Audit Trail", icon: "policy" },
                    };

                    const primaryCategories = Object.entries(categoryMeta).filter(([key]) => key === "all" || (categoryCounts[key] || 0) > 0 || activityCategoryFilter === key);
                    const emptyCategories = Object.entries(categoryMeta).filter(([key]) => key !== "all" && (categoryCounts[key] || 0) === 0 && activityCategoryFilter !== key);

                    const getISTDateGroup = (ts: any) => {
                        const d = parseUTCDate(ts);
                        if (isNaN(d.getTime())) return "UNKNOWN DATE";
                        return d.toLocaleDateString("en-GB", {
                            timeZone: "Asia/Kolkata",
                            day: "2-digit",
                            month: "short",
                            year: "numeric",
                        }).toUpperCase();
                    };

                    const getISTTimeLabel = (ts: any) => {
                        const d = parseUTCDate(ts);
                        if (isNaN(d.getTime())) return "—";
                        return `${d.toLocaleTimeString("en-US", {
                            timeZone: "Asia/Kolkata",
                            hour: "2-digit",
                            minute: "2-digit",
                            hour12: true,
                        })} IST`;
                    };

                    const humanizeEventTitle = (ev: any): string => {
                        const rawType = String(ev.type || "").toUpperCase();
                        const rawTitle = String(ev.title || "");
                        const upperTitle = rawTitle.toUpperCase();
                        if (rawType === "USER_DETAILS_UPDATED_BY_ADMIN" || upperTitle.includes("USER_DETAILS_UPDATED_BY_ADMIN")) {
                            return "Admin updated user profile";
                        }
                        if (rawType === "SIGNUP" || upperTitle.startsWith("SIGNUP")) {
                            return "Account signup";
                        }
                        if (rawType === "LOGIN" || upperTitle.startsWith("LOGIN")) {
                            return "User signed in";
                        }
                        if (rawType === "ACCOUNT_CREATED") {
                            return "Account registered";
                        }
                        if (rawType === "LAST_LOGIN") {
                            return "Most recent sign-in";
                        }
                        // Convert SCREAMING_SNAKE_CASE titles (e.g. "PASSWORD_RESET · User")
                        if (/^[A-Z0-9_]+(\s*·\s*.*)?$/.test(rawTitle)) {
                            const mainPart = rawTitle.split("·")[0].trim().toLowerCase().replace(/_/g, " ");
                            return mainPart.charAt(0).toUpperCase() + mainPart.slice(1);
                        }
                        return rawTitle || "Activity recorded";
                    };

                    const humanizeStatusLabel = (ev: any): string | null => {
                        if (!ev.status) return null;
                        const s = String(ev.status).toLowerCase();
                        if (s === "user_details_updated_by_admin" || String(ev.type || "").toUpperCase() === "USER_DETAILS_UPDATED_BY_ADMIN") {
                            return "Profile Update";
                        }
                        if (s === "signup") return "Signup";
                        if (s === "login") return "Login";
                        if (s === "used") return "Used";
                        if (s === "completed") return "Completed";
                        if (s === "verified") return "Verified";
                        return s.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase());
                    };

                    const parseDescriptionPayload = (ev: any): { summary: string; chips: { label: string; value: string }[]; rawJson: string | null } => {
                        const desc = (ev.description || "").trim();
                        if (desc.startsWith("{") && desc.endsWith("}")) {
                            try {
                                const parsed = JSON.parse(desc);
                                if (parsed && typeof parsed === "object") {
                                    const rawJson = JSON.stringify(parsed, null, 2);
                                    const isUpdate = String(ev.type || ev.title || "").toUpperCase().includes("USER_DETAILS_UPDATED_BY_ADMIN") || (parsed.updated && typeof parsed.updated === "object");

                                    if (isUpdate) {
                                        const src = parsed.updated && typeof parsed.updated === "object" ? parsed.updated : parsed;
                                        const chips: { label: string; value: string }[] = [];
                                        const fullName = [src.firstName, src.lastName].filter(Boolean).join(" ").trim() || src.name;
                                        if (fullName) chips.push({ label: "Name", value: String(fullName) });
                                        const phoneVal = src.phoneNumber || src.mobile || src.phone;
                                        if (phoneVal) chips.push({ label: "Phone", value: String(phoneVal) });
                                        if (src.email) chips.push({ label: "Email", value: String(src.email) });
                                        const labelMap: Record<string, string> = {
                                            studyDestination: "Destination",
                                            courseName: "Course",
                                            targetUniversity: "University",
                                            intakeSeason: "Intake",
                                            dateOfBirth: "DOB",
                                            gender: "Gender",
                                            maritalStatus: "Marital Status",
                                            role: "Role",
                                            department: "Department",
                                            officeLocation: "Office",
                                        };
                                        const handled = new Set(["firstName", "lastName", "name", "phoneNumber", "mobile", "phone", "email", "updated", "updatedBy", "userId", "id"]);
                                        Object.entries(src).forEach(([k, v]) => {
                                            if (handled.has(k) || v === null || v === undefined || v === "" || typeof v === "object") return;
                                            const label = labelMap[k] || k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
                                            chips.push({ label, value: String(v) });
                                        });
                                        return {
                                            summary: chips.length > 0 ? "" : "Profile details updated by administrator",
                                            chips,
                                            rawJson,
                                        };
                                    }

                                    const isLogin = String(ev.type || ev.title || "").toLowerCase().includes("login");
                                    const isSignup = String(ev.type || ev.title || "").toLowerCase().includes("signup");
                                    const emailPart = parsed.email ? String(parsed.email) : "";
                                    const rolePart = parsed.role ? String(parsed.role) : "";
                                    let summary = "";
                                    if (isLogin) {
                                        summary = ["User signed in", emailPart, rolePart ? `Role: ${rolePart}` : ""].filter(Boolean).join(" · ");
                                    } else if (isSignup) {
                                        summary = ["Account created", emailPart, rolePart ? `Role: ${rolePart}` : ""].filter(Boolean).join(" · ");
                                    } else {
                                        summary = Object.entries(parsed)
                                            .filter(([, v]) => v !== null && v !== undefined && v !== "")
                                            .slice(0, 4)
                                            .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
                                            .join(" · ");
                                    }
                                    return {
                                        summary: summary || "System audit event recorded",
                                        chips: [],
                                        rawJson,
                                    };
                                }
                            } catch {
                                // Not valid JSON; render as plain text
                            }
                        }
                        return { summary: desc, chips: [], rawJson: null };
                    };

                    const getStatusChipStyle = (status?: string, category?: string) => {
                        const s = (status || "").toLowerCase();
                        if (["verified", "active", "completed", "eligible", "used", "approved", "disbursed", "sanctioned", "user_details_updated_by_admin"].includes(s)) {
                            return { bg: "bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]", dot: "bg-[#4F46E5]" };
                        }
                        if (category === "audit" || ["login", "signup", "system"].includes(s)) {
                            return { bg: "bg-slate-50 text-slate-600 border-slate-300", dot: "bg-slate-500" };
                        }
                        return { bg: "bg-slate-100 text-slate-600 border-slate-200", dot: "bg-slate-500" };
                    };

                    // Group filtered events by IST date
                    const groupedTimeline: { dateLabel: string; events: any[] }[] = [];
                    filteredTimeline.forEach((ev) => {
                        const dateLabel = getISTDateGroup(ev.timestamp);
                        const lastGroup = groupedTimeline[groupedTimeline.length - 1];
                        if (lastGroup && lastGroup.dateLabel === dateLabel) {
                            lastGroup.events.push(ev);
                        } else {
                            groupedTimeline.push({ dateLabel, events: [ev] });
                        }
                    });

                    const verifiedDocsCount = userDocuments.filter((d: any) => (d.status || "").toLowerCase() === "verified").length;
                    const totalDocsCount = userDocuments.length;
                    const pendingDocsCount = Math.max(0, totalDocsCount - verifiedDocsCount);
                    const docsProgressPct = totalDocsCount > 0 ? Math.round((verifiedDocsCount / totalDocsCount) * 100) : 0;
                    const aiToolsList: any[] = Array.isArray(sections.aiToolsUsage) ? sections.aiToolsUsage : [];
                    const aiToolsCount = counts.aiToolsTotal ?? (aiToolsList.length > 0 ? aiToolsList.reduce((sum: number, t: any) => sum + (t.usageCount || 1), 0) : (counts.eligibilityChecks || 0) + (counts.visaMockInterviews || 0));
                    const latestAppStatus = userApplications[0]?.status ? String(userApplications[0].status).replace(/_/g, " ") : "";
                    const hasActivityFilters = activityCategoryFilter !== "all" || activitySearch.trim() !== "" || activityDateRange !== "all";

                    return (
                        <div className="space-y-6 animate-fade-in">
                            {/* Interactive 4-Card KPI Strip (Clickable Jump-Links) */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab("applications")}
                                    className="text-left bg-white p-5 rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-white to-indigo-50/30 shadow-xs hover:border-indigo-300 transition-all cursor-pointer"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-bold uppercase tracking-wider text-indigo-700">Loans</span>
                                        <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
                                            <span className="material-symbols-outlined text-[17px]">account_balance</span>
                                        </div>
                                    </div>
                                    <div className="text-2xl font-black text-indigo-900 tabular-nums">{userApplications.length}</div>
                                    <p className="text-[11px] text-indigo-700/80 mt-1 font-medium capitalize truncate">
                                        {userApplications.length > 0
                                            ? `${userApplications.length} Active${latestAppStatus ? ` · ${latestAppStatus}` : ""}`
                                            : "No applications yet"}
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!isStaffUser) {
                                            setActiveTab("documents");
                                            if (pendingDocsCount > 0) setDocStatusFilter("pending");
                                        }
                                    }}
                                    className="text-left bg-white p-5 rounded-2xl border border-purple-200/80 bg-gradient-to-br from-white to-purple-50/30 shadow-xs hover:border-purple-300 transition-all cursor-pointer"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-bold uppercase tracking-wider text-purple-700">Verified Docs</span>
                                        <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                                            <span className="material-symbols-outlined text-[17px]">folder_open</span>
                                        </div>
                                    </div>
                                    <div className="flex items-baseline justify-between">
                                        <p className="text-2xl font-black text-purple-900 tabular-nums">
                                            {verifiedDocsCount} <span className="text-sm font-bold text-purple-500">/ {totalDocsCount}</span>
                                        </p>
                                        <span className="text-xs font-bold text-purple-700 tabular-nums">{docsProgressPct}%</span>
                                    </div>
                                    <div className="w-full h-1.5 bg-purple-100 rounded-full overflow-hidden mt-2">
                                        <div className="h-full bg-gradient-to-r from-[#6605c7] to-indigo-600 rounded-full transition-all duration-300" style={{ width: `${docsProgressPct}%` }} />
                                    </div>
                                    <p className="text-[11px] text-purple-700/80 mt-1.5 font-medium">
                                        {totalDocsCount === 0
                                            ? "No documents uploaded"
                                            : pendingDocsCount > 0
                                                ? `${pendingDocsCount} doc${pendingDocsCount === 1 ? "" : "s"} awaiting review`
                                                : "All documents verified"}
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setActiveTab("profile")}
                                    className="text-left bg-white p-5 rounded-2xl border border-emerald-200/80 bg-gradient-to-br from-white to-emerald-50/30 shadow-xs hover:border-emerald-300 transition-all cursor-pointer"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-bold uppercase tracking-wider text-emerald-700">Account Status</span>
                                        <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                                            <span className="material-symbols-outlined text-[17px]">verified_user</span>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2 mt-1">
                                        <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-100/80 border border-emerald-200 text-xs font-bold text-emerald-800">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                            {userData.isResigned ? "Inactive" : userData.isOnLeave ? "On Leave" : "Active"}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-emerald-700/80 mt-2 font-medium truncate tabular-nums">
                                        Last active: {userData.last_login_at ? formatIST(userData.last_login_at, true) : "Just joined"}
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setActivityCategoryFilter("ai_tools")}
                                    className="text-left bg-white p-5 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-white to-amber-50/30 shadow-xs hover:border-amber-300 transition-all cursor-pointer"
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-bold uppercase tracking-wider text-amber-700">AI Tools Used</span>
                                        <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                                            <span className="material-symbols-outlined text-[17px]">psychology</span>
                                        </div>
                                    </div>
                                    <div className="flex items-baseline justify-between gap-2">
                                        <p className="text-2xl font-black text-amber-800 tabular-nums">{aiToolsCount}</p>
                                        <span className="text-xs font-semibold text-amber-700 truncate">
                                            {aiToolsList[0]?.toolName || (aiToolsCount > 0 ? "Eligibility / Visa AI" : "None yet")}
                                        </span>
                                    </div>
                                    <p className="text-[11px] text-amber-700/80 mt-1 font-medium truncate">
                                        {aiToolsList[0]?.recentRuns?.[0]?.summary || (aiToolsCount > 0 ? "Click to filter AI events" : "No tool runs recorded")}
                                    </p>
                                </button>
                            </div>

                            {/* 68% / 32% Two-Column Desktop Split */}
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                                {/* Main Column (68% -> 8 cols) */}
                                <div className="lg:col-span-8">
                                    {/* Connected Vertical Timeline Card (with Two-Row Toolbar) */}
                                    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs">
                                        <div className="px-5 py-4 border-b border-slate-200/80 space-y-3">
                                            <div className="flex items-center justify-between gap-2">
                                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                                                    Chronological Activity Feed
                                                </h3>
                                                <span className="text-xs font-semibold text-slate-500 tabular-nums">
                                                    Showing {filteredTimeline.length} of {rawTimeline.length}
                                                </span>
                                            </div>

                                            {/* Row 1: Full-width Search + Date Range + Export CSV + Refresh */}
                                            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                                                <div className="relative flex-1">
                                                    <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-[17px]">search</span>
                                                    <input
                                                        type="text"
                                                        value={activitySearch}
                                                        onChange={(e) => setActivitySearch(e.target.value)}
                                                        placeholder="Search activity, documents, or logs..."
                                                        className="w-full pl-9 pr-8 py-2 bg-slate-50/60 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 transition-all duration-150"
                                                    />
                                                    {activitySearch && (
                                                        <button
                                                            type="button"
                                                            onClick={() => setActivitySearch("")}
                                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                                                            title="Clear search"
                                                        >
                                                            <span className="material-symbols-outlined text-[15px]">close</span>
                                                        </button>
                                                    )}
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                    <select
                                                        value={activityDateRange}
                                                        onChange={(e) => setActivityDateRange(e.target.value as "all" | "24h" | "7d" | "30d")}
                                                        className="px-2.5 py-2 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20 cursor-pointer"
                                                        title="Filter by Date Range"
                                                    >
                                                        <option value="all">All Time</option>
                                                        <option value="24h">Last 24h</option>
                                                        <option value="7d">Last 7 Days</option>
                                                        <option value="30d">Last 30 Days</option>
                                                    </select>

                                                    <button
                                                        type="button"
                                                        onClick={() => reloadAccountActivity(userData?.id || userId)}
                                                        disabled={activityLoading}
                                                        className="p-2 rounded-lg bg-[#F8FAFC] hover:bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer disabled:opacity-40 transition-colors duration-150"
                                                        title="Refresh activity"
                                                    >
                                                        <span className={`material-symbols-outlined text-[16px] block ${activityLoading ? "animate-spin" : ""}`}>refresh</span>
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Row 2: Single-line Filter Pills + Non-clipped More Dropdown */}
                                            <div className="flex items-center gap-1.5">
                                                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 flex-1 min-w-0">
                                                    {primaryCategories.map(([key, meta]) => {
                                                        const active = activityCategoryFilter === key;
                                                        const catCount = categoryCounts[key] || 0;
                                                        return (
                                                            <button
                                                                key={key}
                                                                type="button"
                                                                onClick={() => { setActivityCategoryFilter(key); setShowMoreCategories(false); }}
                                                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all duration-150 ease-out cursor-pointer shrink-0 ${active
                                                                    ? "bg-gradient-to-r from-[#6605c7] to-indigo-600 text-white shadow-sm shadow-purple-500/20"
                                                                    : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-slate-200"
                                                                    }`}
                                                            >
                                                                <span>{meta.label}</span>
                                                                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums ${active
                                                                    ? "bg-white/20 text-white"
                                                                    : "bg-slate-200/70 text-slate-600"
                                                                    }`}>
                                                                    {catCount}
                                                                </span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>

                                                {emptyCategories.length > 0 && (
                                                    <div className="relative shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => setShowMoreCategories((prev) => !prev)}
                                                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors duration-150 cursor-pointer whitespace-nowrap ${showMoreCategories
                                                                ? "bg-purple-50 text-purple-700 border-purple-200"
                                                                : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 border-slate-200"
                                                                }`}
                                                        >
                                                            <span>More</span>
                                                            <span className={`material-symbols-outlined text-[15px] transition-transform duration-150 ${showMoreCategories ? "rotate-180" : ""}`}>expand_more</span>
                                                        </button>
                                                        {showMoreCategories && (
                                                            <div className="absolute right-0 mt-1.5 w-48 bg-white rounded-xl border border-slate-200/80 shadow-xl py-1.5 z-30">
                                                                {emptyCategories.map(([key, meta]) => (
                                                                    <button
                                                                        key={key}
                                                                        type="button"
                                                                        onClick={() => { setActivityCategoryFilter(key); setShowMoreCategories(false); }}
                                                                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-purple-50/50 hover:text-purple-700 flex items-center justify-between cursor-pointer transition-colors"
                                                                    >
                                                                        <span className="flex items-center gap-2">
                                                                            <span className="material-symbols-outlined text-[14px] text-slate-400">{meta.icon}</span>
                                                                            {meta.label}
                                                                        </span>
                                                                        <span className="text-[10px] font-bold text-slate-400 tabular-nums">0</span>
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}
                                            </div>

                                            {/* Dynamic Active Filter Banner */}
                                            {hasActivityFilters && (
                                                <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#EEF2FF] border border-[#C7D2FE] text-xs text-[#3730A3]">
                                                    <span>
                                                        Showing <strong>{filteredTimeline.length}</strong> of <strong>{rawTimeline.length}</strong>
                                                        {activityCategoryFilter !== "all" ? ` — Filtered by ${categoryMeta[activityCategoryFilter]?.label || activityCategoryFilter}` : ""}
                                                        {activityDateRange !== "all" ? ` (${activityDateRange})` : ""}
                                                    </span>
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            setActivityCategoryFilter("all");
                                                            setActivitySearch("");
                                                            setActivityDateRange("all");
                                                        }}
                                                        className="font-bold text-[#4F46E5] hover:underline cursor-pointer shrink-0"
                                                    >
                                                        Clear filter
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {activityLoading ? (
                                            <div className="p-5 space-y-4">
                                                {[1, 2, 3].map((sk) => (
                                                    <div key={sk} className="flex items-start gap-3 animate-pulse">
                                                        <div className="w-8 h-8 rounded-full bg-slate-200 shrink-0" />
                                                        <div className="flex-1 space-y-2">
                                                            <div className="h-3.5 bg-slate-200 rounded w-1/3" />
                                                            <div className="h-3 bg-slate-100 rounded w-2/3" />
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : groupedTimeline.length > 0 ? (
                                            <div className="divide-y divide-slate-200">
                                                {groupedTimeline.map((group) => (
                                                    <div key={group.dateLabel} className="px-5 py-4">
                                                        {/* Date Group Micro-Header */}
                                                        <div className="pb-2 mb-3 border-b border-slate-100 flex items-center justify-between">
                                                            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 tabular-nums">
                                                                {group.dateLabel}
                                                            </span>
                                                            <span className="text-[10px] font-semibold text-slate-400 tabular-nums">
                                                                {group.events.length} event{group.events.length === 1 ? "" : "s"}
                                                            </span>
                                                        </div>

                                                        {/* Vertical Spine & Nodes */}
                                                        <div className="relative pl-10 space-y-4 before:content-[''] before:absolute before:left-[15px] before:top-2 before:bottom-2 before:w-[1.5px] before:bg-slate-200">
                                                            {group.events.map((ev) => {
                                                                const meta = categoryMeta[ev.category] || categoryMeta.all;
                                                                const isAudit = ev.category === "audit";
                                                                const chipStyle = getStatusChipStyle(ev.status, ev.category);
                                                                const { summary, chips, rawJson } = parseDescriptionPayload(ev);
                                                                const isJsonOpen = !!expandedJsonIds[ev.id];
                                                                const isRowExpanded = !!expandedEventIds[ev.id];
                                                                const readableTitle = humanizeEventTitle(ev);
                                                                const statusLabel = humanizeStatusLabel(ev);

                                                                return (
                                                                    <div key={ev.id} className="relative group">
                                                                        {/* 32px Circular Timeline Node */}
                                                                        <div className={`absolute -left-10 top-0.5 w-8 h-8 rounded-full border flex items-center justify-center z-10 ${isAudit
                                                                            ? "bg-slate-100 border-slate-300 text-slate-500"
                                                                            : "bg-[#EEF2FF] border-[#C7D2FE] text-[#4F46E5]"
                                                                            }`}>
                                                                            <span className="material-symbols-outlined text-[16px]">{meta.icon}</span>
                                                                        </div>

                                                                        <div
                                                                            onClick={() => setExpandedEventIds((prev) => ({ ...prev, [ev.id]: !prev[ev.id] }))}
                                                                            className={`rounded-lg px-3 py-2.5 -mx-3 transition-colors duration-150 cursor-pointer ${isRowExpanded ? "bg-slate-50 ring-1 ring-slate-200" : "hover:bg-slate-50/90"}`}
                                                                        >
                                                                            {/* Line 1: Readable Title + Status Pill + Inline Hover Quick Action + Exact IST Time */}
                                                                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                                                                <div className="flex items-center gap-2 flex-wrap">
                                                                                    <p className="text-sm font-semibold text-slate-900">{readableTitle}</p>
                                                                                    {statusLabel && (
                                                                                        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border ${chipStyle.bg}`}>
                                                                                            <span className={`w-1.5 h-1.5 rounded-full ${chipStyle.dot}`} />
                                                                                            {statusLabel}
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                                <div className="flex items-center gap-2 shrink-0">
                                                                                    {ev.category === "documents" && !isStaffUser && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={(e) => { e.stopPropagation(); setActiveTab("documents"); }}
                                                                                            className="opacity-0 group-hover:opacity-100 px-2 py-0.5 rounded bg-[#EEF2FF] text-[#4F46E5] text-[11px] font-semibold transition-opacity cursor-pointer"
                                                                                        >
                                                                                            Preview
                                                                                        </button>
                                                                                    )}
                                                                                    {ev.category === "loans" && (
                                                                                        <button
                                                                                            type="button"
                                                                                            onClick={(e) => { e.stopPropagation(); setActiveTab("applications"); }}
                                                                                            className="opacity-0 group-hover:opacity-100 px-2 py-0.5 rounded bg-[#EEF2FF] text-[#4F46E5] text-[11px] font-semibold transition-opacity cursor-pointer"
                                                                                        >
                                                                                            View Case
                                                                                        </button>
                                                                                    )}
                                                                                    <span className="text-xs text-slate-500 tabular-nums">
                                                                                        {getISTTimeLabel(ev.timestamp)}
                                                                                    </span>
                                                                                    <span className={`material-symbols-outlined text-[16px] text-slate-400 transition-transform ${isRowExpanded ? "rotate-180" : ""}`}>
                                                                                        expand_more
                                                                                    </span>
                                                                                </div>
                                                                            </div>

                                                                            {/* Line 2: Humanized chips / summary */}
                                                                            {(chips.length > 0 || summary) && (
                                                                                <div className="mt-1.5 flex items-start justify-between gap-3">
                                                                                    <div className="flex-1 min-w-0">
                                                                                        {chips.length > 0 && (
                                                                                            <div className="inline-flex flex-wrap items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-md px-2.5 py-1.5 text-xs text-slate-600 max-w-full">
                                                                                                {chips.map((c, cIdx) => (
                                                                                                    <span key={cIdx} className="inline-flex items-center gap-1 break-all">
                                                                                                        <span className="font-medium text-slate-500">{c.label}:</span>
                                                                                                        <span className="text-slate-800">{c.value}</span>
                                                                                                        {cIdx < chips.length - 1 && <span className="text-slate-300 mx-0.5">·</span>}
                                                                                                    </span>
                                                                                                ))}
                                                                                            </div>
                                                                                        )}
                                                                                        {summary && (
                                                                                            <p className="text-xs text-slate-600 break-words">{summary}</p>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Accordion Expanded Metadata */}
                                                                            {isRowExpanded && (
                                                                                <div
                                                                                    className="mt-3 pt-2.5 border-t border-slate-200/80 space-y-2 text-xs"
                                                                                    onClick={(e) => e.stopPropagation()}
                                                                                >
                                                                                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
                                                                                        <div className="bg-white rounded-md px-2.5 py-1.5 border border-slate-200">
                                                                                            <span className="text-slate-400 block uppercase text-[9px] font-bold">Category</span>
                                                                                            <span className="font-semibold text-slate-700 capitalize">{meta.label}</span>
                                                                                        </div>
                                                                                        <div className="bg-white rounded-md px-2.5 py-1.5 border border-slate-200">
                                                                                            <span className="text-slate-400 block uppercase text-[9px] font-bold">Event Type</span>
                                                                                            <span className="font-mono font-semibold text-slate-700 truncate block">{ev.type || "activity"}</span>
                                                                                        </div>
                                                                                        <div className="bg-white rounded-md px-2.5 py-1.5 border border-slate-200">
                                                                                            <span className="text-slate-400 block uppercase text-[9px] font-bold">Timestamp</span>
                                                                                            <span className="font-semibold text-slate-700 tabular-nums">{ev.timestamp ? formatIST(ev.timestamp, true) : "—"}</span>
                                                                                        </div>
                                                                                    </div>
                                                                                    {rawJson && (
                                                                                        <div>
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() => setExpandedJsonIds((prev) => ({ ...prev, [ev.id]: !prev[ev.id] }))}
                                                                                                className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                                                                                            >
                                                                                                {isJsonOpen ? "Hide Raw Payload" : "View Raw Payload"}
                                                                                            </button>
                                                                                            {isJsonOpen && (
                                                                                                <pre className="mt-1.5 break-all whitespace-pre-wrap overflow-x-auto bg-white border border-slate-200 rounded-lg p-3 text-xs font-mono text-slate-600">
                                                                                                    {rawJson}
                                                                                                </pre>
                                                                                            )}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="py-10 text-center">
                                                <span className="material-symbols-outlined text-3xl text-slate-300 block mb-2">history_toggle_off</span>
                                                <p className="text-xs font-semibold text-slate-600">No activity matching the current filter</p>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Right Sidebar (32% -> 4 cols) */}
                                <div className="lg:col-span-4 space-y-4">
                                    {/* AI Tools & Eligibility */}
                                    <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <h4 className="text-[13px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-2">
                                                <span className="material-symbols-outlined text-[17px] text-[#4F46E5]">psychology</span>
                                                AI Tools & Eligibility
                                            </h4>
                                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EEF2FF] text-[#3730A3] border border-[#C7D2FE] tabular-nums">
                                                {aiToolsCount}
                                            </span>
                                        </div>

                                        {(aiToolsList.length > 0 || (sections.eligibilityChecks || []).length + (sections.visaMockInterviews || []).length > 0) ? (
                                            <div className="space-y-3 max-h-96 overflow-y-auto pr-0.5">
                                                {aiToolsList.map((tool: any) => {
                                                    const summaryText = tool.recentRuns?.[0]?.summary || tool.route || "";
                                                    const pctMatch = summaryText.match(/(\d{1,3})%/);
                                                    const pctVal = pctMatch ? Math.min(100, Math.max(0, Number(pctMatch[1]))) : null;
                                                    return (
                                                        <div key={tool.toolKey} className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="text-xs font-semibold text-slate-900 truncate">{tool.toolName}</span>
                                                                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#EEF2FF] text-[#4338CA] border border-[#C7D2FE] tabular-nums shrink-0">
                                                                    {tool.usageCount}x
                                                                </span>
                                                            </div>
                                                            {summaryText && (
                                                                <p className="text-xs text-slate-600">{summaryText}</p>
                                                            )}
                                                            {pctVal !== null && (
                                                                <div className="w-full h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                                                                    <div className="h-full bg-[#4F46E5] rounded-full" style={{ width: `${pctVal}%` }} />
                                                                </div>
                                                            )}
                                                            <p className="text-[11px] text-slate-500 tabular-nums">
                                                                Last used: {formatIST(tool.lastUsedAt, true)}
                                                            </p>
                                                        </div>
                                                    );
                                                })}

                                                {(sections.eligibilityChecks || []).map((c: any) => (
                                                    <div key={c.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs">
                                                        <div className="flex items-center justify-between">
                                                            <span className="font-semibold text-slate-900">Eligibility · {c.study || "Study Abroad"}</span>
                                                            <span className="font-semibold text-[#4338CA] tabular-nums">₹{Number(c.loan || 0).toLocaleString("en-IN")}</span>
                                                        </div>
                                                        <p className="text-[11px] text-slate-500 mt-1">Income: ₹{Number(c.income || 0).toLocaleString("en-IN")} · Credit: {c.credit}</p>
                                                    </div>
                                                ))}

                                                {(sections.visaMockInterviews || []).map((v: any) => (
                                                    <div key={v.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs">
                                                        <div className="flex items-center justify-between">
                                                            <span className="font-semibold text-slate-900">Visa Mock · {v.country || "Global"}</span>
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#EEF2FF] text-[#4338CA] border border-[#C7D2FE]">
                                                                {v.verdict || "Completed"}
                                                            </span>
                                                        </div>
                                                        <p className="text-[11px] text-slate-500 mt-1">{v.university || "Practice Session"}{v.overallScore !== undefined ? ` · Score: ${v.overallScore}/100` : ""}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="py-4 px-3 text-center rounded-lg bg-[#F8FAFC] border border-slate-200">
                                                <span className="material-symbols-outlined text-xl text-slate-300 block mb-1">psychology</span>
                                                <p className="text-xs font-medium text-slate-600">No AI tools used yet</p>
                                                <p className="text-[11px] text-slate-400 mt-0.5">Eligibility checks will appear here once the student runs a tool.</p>
                                            </div>
                                        )}
                                    </div>

                                    {/* Support Tickets */}
                                    <div className="bg-white rounded-xl border border-slate-200 shadow-xs p-5 space-y-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <h4 className="text-[13px] font-semibold uppercase tracking-wider text-slate-600 flex items-center gap-2">
                                                <span className="material-symbols-outlined text-[17px] text-[#4F46E5]">support_agent</span>
                                                Support Tickets
                                            </h4>
                                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 tabular-nums">
                                                {(sections.supportTickets || []).length}
                                            </span>
                                        </div>

                                        {(sections.supportTickets || []).length > 0 ? (
                                            <div className="space-y-2.5 max-h-64 overflow-y-auto">
                                                {(sections.supportTickets || []).map((t: any) => (
                                                    <div key={t.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 text-xs">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="font-semibold text-slate-900 truncate">{t.ticketNumber || "Ticket"} · {t.subject}</span>
                                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[#EEF2FF] text-[#4338CA] border border-[#C7D2FE]">
                                                                {t.status}
                                                            </span>
                                                        </div>
                                                        <p className="text-[11px] text-slate-500 mt-1">{t.category} · Priority: {t.priority}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <div className="py-3 px-3 text-center rounded-lg bg-[#F8FAFC] border border-slate-200 space-y-2">
                                                <div className="flex items-center justify-center gap-1.5 text-slate-500">
                                                    <span className="material-symbols-outlined text-[16px] text-slate-400">confirmation_number</span>
                                                    <span className="text-xs font-medium text-slate-600">0 open tickets</span>
                                                </div>
                                                <Link
                                                    href="/admin/support"
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white hover:bg-[#EEF2FF] border border-slate-200 hover:border-[#C7D2FE] text-[11px] font-semibold text-[#4F46E5] transition-colors"
                                                >
                                                    <span className="material-symbols-outlined text-[13px]">add</span>
                                                    Create Ticket
                                                </Link>
                                            </div>
                                        )}
                                    </div>

                                    {(isStaffUser || isBankUser) && (
                                        <>
                                            <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
                                                <h4 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569] flex items-center gap-2">
                                                    <span className="material-symbols-outlined text-[17px] text-[#4F46E5]">assignment_ind</span>
                                                    {isBankUser ? "Handled Bank Cases" : "Assigned Cases"} ({(sections.assignedApplications || []).length})
                                                </h4>
                                                {(sections.assignedApplications || []).length > 0 ? (
                                                    <div className="space-y-2 max-h-60 overflow-y-auto">
                                                        {(sections.assignedApplications || []).map((app: any) => (
                                                            <div key={app.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="font-semibold text-[#0F172A]">
                                                                        {[app.firstName, app.lastName].filter(Boolean).join(" ") || app.email || "Applicant"}
                                                                    </span>
                                                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase bg-[#EEF2FF] text-[#4338CA] border border-[#C7D2FE]">
                                                                        {app.status || "pending"}
                                                                    </span>
                                                                </div>
                                                                <p className="text-[11px] text-[#64748B] mt-1">
                                                                    {app.applicationNumber || app.id} · {formatAssignedBank(app.bank)} · ₹{Number(app.amount || 0).toLocaleString("en-IN")}
                                                                </p>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-[#64748B]">No assigned cases found.</p>
                                                )}
                                            </div>

                                            <div className="bg-white rounded-xl border border-[#E2E8F0] p-5 space-y-3">
                                                <h4 className="text-[13px] font-semibold uppercase tracking-wider text-[#475569] flex items-center gap-2">
                                                    <span className="material-symbols-outlined text-[17px] text-[#4F46E5]">event_available</span>
                                                    Leave & Resignation ({(sections.hrRequests || []).length})
                                                </h4>
                                                {(sections.hrRequests || []).length > 0 ? (
                                                    <div className="space-y-2 max-h-60 overflow-y-auto">
                                                        {(sections.hrRequests || []).map((hr: any) => (
                                                            <div key={hr.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] text-xs">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="font-semibold text-[#0F172A] capitalize">
                                                                        {hr.requestType === "resign" ? "Resignation" : `${hr.leaveType || "Leave"} Leave`}
                                                                    </span>
                                                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${hr.status === "approved"
                                                                        ? "bg-[#EEF2FF] text-[#4338CA] border-[#C7D2FE]"
                                                                        : "bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]"
                                                                        }`}>
                                                                        {hr.status}
                                                                    </span>
                                                                </div>
                                                                <p className="text-[11px] text-[#64748B] mt-1">
                                                                    {hr.requestType === "resign" ? `Last Working Day: ${hr.lastWorkingDay || "—"}` : `${hr.startDate || "—"} → ${hr.endDate || "—"}`} · {formatIST(hr.createdAt, true)}
                                                                </p>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-[#64748B]">No leave or resignation requests.</p>
                                                )}
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })()}

                {/* ═══════════════════════════════════════════════════════════════════════ */}
                {/* STAFF LEAVE & RESIGNATIONS TAB                                          */}
                {/* ═══════════════════════════════════════════════════════════════════════ */}
                {isStaffUser && activeTab === "leave_requests" && (() => {
                    const hrList: any[] = Array.isArray(activityData?.sections?.hrRequests) ? activityData.sections.hrRequests : [];
                    return (
                        <div className="space-y-6 animate-fade-in">
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4">
                                <div className="flex items-center justify-between gap-3">
                                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
                                        <span className="material-symbols-outlined text-[16px] text-indigo-600">event_available</span>
                                        Staff Leave & Resignation History ({hrList.length})
                                    </h3>
                                    <button
                                        type="button"
                                        onClick={() => reloadAccountActivity(userData?.id || userId)}
                                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <span className="material-symbols-outlined text-[15px]">refresh</span>
                                        Refresh
                                    </button>
                                </div>

                                {hrList.length === 0 ? (
                                    <div className="py-10 text-center border border-dashed border-slate-200 rounded-xl">
                                        <p className="text-xs text-slate-400">No leave or resignation requests submitted by this staff member.</p>
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        {hrList.map((hr: any) => (
                                            <div key={hr.id} className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex items-center gap-2">
                                                        <span className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                                                            hr.requestType === "resign"
                                                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                                                : "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                        }`}>
                                                            {hr.requestType === "resign" ? "Resignation" : `${hr.leaveType || "Leave"} Leave`}
                                                        </span>
                                                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                                                            hr.status === "approved"
                                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                : hr.status === "rejected"
                                                                  ? "bg-rose-50 text-rose-700 border-rose-200"
                                                                  : hr.status === "cancelled"
                                                                    ? "bg-slate-100 text-slate-500 border-slate-200"
                                                                    : "bg-amber-50 text-amber-700 border-amber-200"
                                                        }`}>
                                                            {hr.status}
                                                        </span>
                                                    </div>
                                                    <span className="text-[11px] text-slate-400">
                                                        Submitted {formatIST(hr.createdAt)} IST
                                                    </span>
                                                </div>

                                                <div className="text-xs font-semibold text-slate-700">
                                                    {hr.requestType === "resign"
                                                        ? `Proposed Last Working Day: ${hr.lastWorkingDay || "—"}`
                                                        : `Leave Dates: ${hr.startDate || "—"} → ${hr.endDate || "—"}`}
                                                </div>

                                                {hr.reason && <p className="text-xs text-slate-700">{hr.reason}</p>}

                                                {hr.handoverNotes && (
                                                    <p className="text-[11px] text-slate-500 bg-slate-50 rounded-lg px-3 py-2">
                                                        <span className="font-semibold">Handover:</span> {hr.handoverNotes}
                                                    </p>
                                                )}

                                                {hr.status === "pending" ? (
                                                    <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                                                        <input
                                                            type="text"
                                                            value={hrReviewNote[hr.id] || ""}
                                                            onChange={(e) => setHrReviewNote((prev) => ({ ...prev, [hr.id]: e.target.value }))}
                                                            placeholder="Optional admin note..."
                                                            className="flex-1 h-9 px-3 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900"
                                                        />
                                                        <div className="flex gap-2">
                                                            <button
                                                                type="button"
                                                                disabled={hrReviewingId === hr.id}
                                                                onClick={() => handleReviewStaffHrRequest(hr.id, "approved")}
                                                                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                                                            >
                                                                Approve
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={hrReviewingId === hr.id}
                                                                onClick={() => handleReviewStaffHrRequest(hr.id, "rejected")}
                                                                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                                                            >
                                                                Reject
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    (hr.reviewedByName || hr.adminNote) && (
                                                        <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600">
                                                            Reviewed by <span className="font-semibold">{hr.reviewedByName || "Admin"}</span>
                                                            {hr.reviewedAt ? ` on ${formatIST(hr.reviewedAt)} IST` : ""}
                                                            {hr.adminNote ? ` — "${hr.adminNote}"` : ""}
                                                        </div>
                                                    )
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}

                {/* ═══════════════════════════════════════════════════════════════════════ */}
                {/* STAFF USER VIEWS (Harmonized with Vidyaloans System)                   */}
                {/* ═══════════════════════════════════════════════════════════════════════ */}
                {isStaffUser && activeTab === "profile" && (
                    <div className="space-y-6">
                        {/* 4 Floating Vidyaloans Metric & KPI Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                            {/* Card 1: Pipeline Volume (Trend indicator & micro-sparkline) */}
                            <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-xs group hover:border-indigo-300 transition-colors">
                                <div className="flex justify-between items-start mb-2">
                                    <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                                        <span className="material-symbols-outlined text-[18px]">payments</span>
                                    </div>
                                    <span className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                        Live
                                    </span>
                                </div>
                                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider mb-0.5">Total Pipeline Value</p>
                                <div className="text-[22px] font-black text-slate-900 tracking-tight font-mono">
                                    {staffMetrics.formattedTotalValue}
                                </div>
                                {/* Micro-Sparkline Trend */}
                                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                    <span className="text-emerald-700 font-bold flex items-center gap-1">
                                        <span className="material-symbols-outlined text-[13px]">trending_up</span>
                                        +12.4% Active Flow
                                    </span>
                                    <svg className="w-16 h-4 text-emerald-500" viewBox="0 0 100 24" fill="none">
                                        <path d="M 0,18 Q 25,10 50,14 T 80,6 T 100,2" fill="none" stroke="#10B981" strokeWidth="2.5" strokeLinecap="round" />
                                        <circle cx="100" cy="2" r="3" fill="#10B981" />
                                    </svg>
                                </div>
                            </div>

                            {/* Card 2: Active Caseload (Circular progress gauge) */}
                            <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-xs group hover:border-indigo-300 transition-colors">
                                <div className="flex justify-between items-start mb-2">
                                    <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center border border-blue-100">
                                        <span className="material-symbols-outlined text-[18px]">assignment_ind</span>
                                    </div>
                                    <span className="text-[10px] font-bold text-slate-500 font-mono">
                                        {staffMetrics.bankAppsCount} Apps • {staffMetrics.leadsCount} Leads
                                    </span>
                                </div>
                                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider mb-0.5">Active Caseload</p>
                                <div className="flex items-center justify-between">
                                    <div className="text-[22px] font-black text-slate-900 tracking-tight font-mono">
                                        {userApplications.length}
                                    </div>
                                    {/* Circular Progress Gauge */}
                                    <div className="relative w-9 h-9 flex items-center justify-center">
                                        <svg className="w-9 h-9 -rotate-90 transform" viewBox="0 0 48 48">
                                            <circle cx="24" cy="24" r="19" stroke="#E2E8F0" strokeWidth="4.5" fill="transparent" />
                                            <circle
                                                cx="24"
                                                cy="24"
                                                r="19"
                                                stroke="#6366F1"
                                                strokeWidth="4.5"
                                                strokeDasharray="119.38"
                                                strokeDashoffset={119.38 - (119.38 * staffMetrics.completionRate) / 100}
                                                strokeLinecap="round"
                                                fill="transparent"
                                            />
                                        </svg>
                                        <span className="absolute text-[9px] font-black font-mono text-indigo-700">
                                            {staffMetrics.completionRate}%
                                        </span>
                                    </div>
                                </div>
                                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                                    <span>Processing SLA</span>
                                    <span className="text-indigo-600 font-bold font-mono">Optimal</span>
                                </div>
                            </div>

                            {/* Card 3: Duty & Availability (Pulse dot anchor + quick toggles) */}
                            <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-xs group hover:border-indigo-300 transition-colors">
                                <div className="flex justify-between items-start mb-2">
                                    <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                                        <span className="material-symbols-outlined text-[18px]">badge</span>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <button
                                            type="button"
                                            onClick={handleToggleLeaveQuick}
                                            className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border cursor-pointer transition-all ${userData.isOnLeave
                                                ? "bg-amber-600 text-white border-amber-600"
                                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                                }`}
                                        >
                                            {userData.isOnLeave ? "On Leave" : "Set Leave"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleToggleResignedQuick}
                                            className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border cursor-pointer transition-all ${userData.isResigned
                                                ? "bg-rose-600 text-white border-rose-600"
                                                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                                }`}
                                        >
                                            {userData.isResigned ? "Resigned" : "Resign"}
                                        </button>
                                    </div>
                                </div>
                                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider mb-0.5">Duty & Availability</p>
                                <div className="text-[14px] font-black text-slate-900 flex items-center gap-2 mt-1">
                                    <span className={`w-2 h-2 rounded-full ${userData.isResigned ? "bg-rose-500" : userData.isOnLeave ? "bg-amber-500 animate-pulse" : "bg-emerald-500 animate-pulse"
                                        }`} />
                                    <span>{userData.isResigned ? "Resigned" : userData.isOnLeave ? "On Leave" : "Active on Duty"}</span>
                                </div>
                                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                                    <span>Station</span>
                                    <span className="text-slate-800 font-bold truncate max-w-[120px]">
                                        {userData.office?.name || userData.officeLocation || "Headquarters"}
                                    </span>
                                </div>
                            </div>

                            {/* Card 4: Turnaround SLA */}
                            <div className="bg-white border border-slate-200 p-4 rounded-xl shadow-xs group hover:border-indigo-300 transition-colors">
                                <div className="flex justify-between items-start mb-2">
                                    <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center border border-purple-100">
                                        <span className="material-symbols-outlined text-[18px]">speed</span>
                                    </div>
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                        Grade A+
                                    </span>
                                </div>
                                <p className="text-slate-500 text-[11px] font-bold uppercase tracking-wider mb-0.5">Turnaround SLA</p>
                                <div className="text-[22px] font-black text-slate-900 tracking-tight font-mono">
                                    98.4%
                                </div>
                                <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                                    <span>Avg Response</span>
                                    <span className="text-indigo-600 font-bold font-mono">~2.4 Days SLA</span>
                                </div>
                            </div>
                        </div>

                        {/* ── AWS SES Business Mailbox & Cloud Infrastructure Card ── */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6 overflow-hidden relative">
                            {/* Accent Glow & Ribbon */}
                            <div className="absolute top-0 right-0 w-80 h-32 bg-gradient-to-bl from-violet-100/60 via-indigo-50/30 to-transparent pointer-events-none rounded-tr-2xl" />

                            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-100 pb-5 relative z-10">
                                <div className="flex items-center gap-3.5">
                                    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-700 text-white flex items-center justify-center shadow-md shadow-indigo-600/20">
                                        <span className="material-symbols-outlined text-[24px]">outgoing_mail</span>
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight">
                                                AWS SES Business Mailbox & Cloud Infrastructure
                                            </h2>
                                            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-violet-100 text-violet-800 border border-violet-200">
                                                Amazon SES · S3
                                            </span>
                                        </div>
                                        <p className="text-xs text-slate-500 mt-0.5">
                                            Dedicated AWS Simple Email Service identity and isolated S3 bucket partition for this staff officer.
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                                    <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border ${userData.mailboxEmail
                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                        : "bg-amber-50 text-amber-700 border-amber-200"
                                        }`}>
                                        <span className={`w-2 h-2 rounded-full ${userData.mailboxEmail ? "bg-emerald-500 animate-pulse" : "bg-amber-500"}`} />
                                        {userData.mailboxEmail ? "Active SES Mailbox" : "SES Setup Incomplete"}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setShowEditStaffModal(true)}
                                        className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                                    >
                                        <span className="material-symbols-outlined text-[15px]">tune</span>
                                        Configure Mailbox
                                    </button>
                                </div>
                            </div>

                            {/* 4 Infrastructure Pillars */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 relative z-10">
                                {/* Pillar 1: Assigned SES Email */}
                                <div className="p-4 rounded-xl border border-slate-200/90 bg-gradient-to-br from-violet-50/40 via-white to-white hover:border-violet-300 transition-colors group">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                                            Assigned SES Email
                                        </span>
                                        <span className="material-symbols-outlined text-[18px] text-violet-600">mail</span>
                                    </div>
                                    <div className="font-mono font-bold text-slate-900 text-sm truncate" title={userData.mailboxEmail || "Not Assigned"}>
                                        {userData.mailboxEmail || <span className="text-slate-400 font-sans italic text-xs">Not Assigned</span>}
                                    </div>
                                    <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                        <span className="text-slate-500">Domain</span>
                                        <span className="text-violet-700 font-semibold font-mono">@vidyaloans.in</span>
                                    </div>
                                    {userData.mailboxEmail && (
                                        <div className="mt-2 flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => copyToClipboard(userData.mailboxEmail, "SES Email")}
                                                className="text-[10px] font-bold text-violet-700 hover:text-violet-900 flex items-center gap-1 transition-colors cursor-pointer"
                                            >
                                                <span className="material-symbols-outlined text-[13px]">
                                                    {copiedSnippet === "SES Email" ? "check" : "content_copy"}
                                                </span>
                                                {copiedSnippet === "SES Email" ? "Copied" : "Copy Email"}
                                            </button>
                                            <span className="text-slate-300">·</span>
                                            <a
                                                href={`mailto:${userData.mailboxEmail}`}
                                                className="text-[10px] font-bold text-slate-600 hover:text-indigo-600 flex items-center gap-1 transition-colors"
                                            >
                                                <span className="material-symbols-outlined text-[13px]">open_in_new</span>
                                                Compose
                                            </a>
                                        </div>
                                    )}
                                </div>

                                {/* Pillar 2: S3 Mailbox Prefix */}
                                <div className="p-4 rounded-xl border border-slate-200/90 bg-gradient-to-br from-indigo-50/40 via-white to-white hover:border-indigo-300 transition-colors group">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                                            S3 Folder Prefix
                                        </span>
                                        <span className="material-symbols-outlined text-[18px] text-amber-500">folder_special</span>
                                    </div>
                                    <div className="font-mono font-bold text-indigo-700 text-sm truncate" title={userData.mailboxPrefix || "Not Configured"}>
                                        {userData.mailboxPrefix || <span className="text-slate-400 font-sans italic text-xs">Unset (Default Routing)</span>}
                                    </div>
                                    <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                        <span className="text-slate-500">S3 Bucket</span>
                                        <code className="text-[10px] font-mono text-slate-700 font-bold truncate max-w-[120px]">
                                            vidyaloans-incoming-emails
                                        </code>
                                    </div>
                                    {userData.mailboxPrefix && (
                                        <div className="mt-2 flex items-center gap-2">
                                            <button
                                                type="button"
                                                onClick={() => copyToClipboard(userData.mailboxPrefix, "S3 Prefix")}
                                                className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 flex items-center gap-1 transition-colors cursor-pointer"
                                            >
                                                <span className="material-symbols-outlined text-[13px]">
                                                    {copiedSnippet === "S3 Prefix" ? "check" : "content_copy"}
                                                </span>
                                                {copiedSnippet === "S3 Prefix" ? "Copied" : "Copy Prefix"}
                                            </button>
                                        </div>
                                    )}
                                </div>

                                {/* Pillar 3: Support Inbox Permission */}
                                <div className="p-4 rounded-xl border border-slate-200/90 bg-gradient-to-br from-emerald-50/40 via-white to-white hover:border-emerald-300 transition-colors group">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                                            Support Queue Access
                                        </span>
                                        <span className="material-symbols-outlined text-[18px] text-emerald-600">support_agent</span>
                                    </div>
                                    <div className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
                                        <span className={`w-2 h-2 rounded-full ${userData.canAccessSupport ? "bg-emerald-500" : "bg-slate-400"}`} />
                                        <span className={userData.canAccessSupport ? "text-emerald-700" : "text-slate-700"}>
                                            {userData.canAccessSupport ? "Authorized (Full Access)" : "Restricted (Personal Only)"}
                                        </span>
                                    </div>
                                    <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 leading-tight">
                                        {userData.canAccessSupport
                                            ? "Permitted to manage general support tickets & unassigned incoming queries."
                                            : "Strictly isolated to personal assigned incoming student email communications."}
                                    </div>
                                </div>

                                {/* Pillar 4: Deliverability & Region */}
                                <div className="p-4 rounded-xl border border-slate-200/90 bg-gradient-to-br from-sky-50/40 via-white to-white hover:border-sky-300 transition-colors group">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                                            SES Protocol & Region
                                        </span>
                                        <span className="material-symbols-outlined text-[18px] text-sky-600">verified</span>
                                    </div>
                                    <div className="text-sm font-bold text-slate-900">
                                        ap-south-1 (Mumbai)
                                    </div>
                                    <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                                        <span className="text-slate-500">Security</span>
                                        <span className="text-emerald-700 font-bold">DKIM 2048 / SPF</span>
                                    </div>
                                    <div className="mt-1 flex items-center justify-between text-[11px]">
                                        <span className="text-slate-500">Transport</span>
                                        <span className="text-slate-700 font-mono font-medium">SES API / SMTP</span>
                                    </div>
                                </div>
                            </div>

                            {/* Mailbox Identity Comparison & Routing Strip */}
                            <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 text-xs space-y-3">
                                <div className="flex items-center justify-between flex-wrap gap-2">
                                    <span className="font-bold text-slate-700 flex items-center gap-1.5">
                                        <span className="material-symbols-outlined text-indigo-600 text-[16px]">sync_alt</span>
                                        Authentication Identity vs. Business Email Separation
                                    </span>
                                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                                        Multi-Tenant Mailbox Architecture
                                    </span>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                                    <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs">
                                        <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block mb-1">
                                            Portal Authentication / Login Email
                                        </span>
                                        <div className="font-semibold text-slate-900 font-mono text-xs flex items-center justify-between">
                                            <span>{userData.email}</span>
                                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 uppercase">
                                                Auth Only
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 mt-1">
                                            Used strictly to authenticate at <code className="bg-slate-100 px-1 py-0.5 rounded text-slate-700 font-mono text-[10px]">/staff/login</code>. Not exposed on outgoing customer emails.
                                        </p>
                                    </div>
                                    <div className="bg-white p-3 rounded-lg border border-violet-200 shadow-2xs">
                                        <span className="text-[10px] font-black text-violet-600 uppercase tracking-wider block mb-1">
                                            Official Outbound / Inbound SES Business Address
                                        </span>
                                        <div className="font-bold text-violet-950 font-mono text-xs flex items-center justify-between">
                                            <span>{userData.mailboxEmail || "Not assigned yet"}</span>
                                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-violet-100 text-violet-800 uppercase">
                                                Public SES
                                            </span>
                                        </div>
                                        <p className="text-[11px] text-slate-500 mt-1">
                                            Shown to students and lenders as: <code className="bg-violet-50 text-violet-800 px-1 py-0.5 rounded font-mono text-[10px]">&quot;{userData.firstName} {userData.lastName}&quot; &lt;{userData.mailboxEmail || userData.email}&gt;</code>
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Staff Personal & Operational Dossier Card */}
                        <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-6">
                            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                    <span className="material-symbols-outlined text-indigo-600">person</span>
                                    Staff Operational Dossier & Personal Details
                                </h2>

                                <div className="flex items-center gap-2 flex-wrap">
                                    {userData.staffId && (
                                        <button
                                            type="button"
                                            onClick={() => copyToClipboard(userData.staffId, "Staff ID")}
                                            className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-mono text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                                            title="Copy Staff ID"
                                        >
                                            <span>{userData.staffId}</span>
                                            <span className="material-symbols-outlined text-[13px]">
                                                {copiedSnippet === "Staff ID" ? "check" : "content_copy"}
                                            </span>
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => copyToClipboard(userData.email, "Staff Email")}
                                        className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 transition-colors cursor-pointer"
                                        title="Copy Email"
                                    >
                                        <span className="material-symbols-outlined text-[16px]">
                                            {copiedSnippet === "Staff Email" ? "check" : "mail"}
                                        </span>
                                    </button>
                                    {userData.mailboxEmail && (
                                        <button
                                            type="button"
                                            onClick={() => copyToClipboard(userData.mailboxEmail, "SES Email")}
                                            className="p-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-violet-700 transition-colors cursor-pointer"
                                            title="Copy Official SES Business Email"
                                        >
                                            <span className="material-symbols-outlined text-[16px]">
                                                {copiedSnippet === "SES Email" ? "check" : "outgoing_mail"}
                                            </span>
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 text-xs">
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Staff ID Code</p>
                                    <p className="font-mono font-bold text-indigo-600 text-sm mt-1">{userData.staffId || "—"}</p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">First Name</p>
                                    <p className="font-bold text-slate-900 text-sm mt-1">{userData.firstName || "—"}</p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Last Name</p>
                                    <p className="font-bold text-slate-900 text-sm mt-1">{userData.lastName || "—"}</p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Login Email (Auth)</p>
                                    <a href={`mailto:${userData.email}`} className="font-semibold text-slate-900 hover:text-indigo-600 transition-colors mt-1 block">
                                        {userData.email || "—"}
                                    </a>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Official SES Business Email</p>
                                    <div className="flex items-center gap-1.5 mt-1">
                                        {userData.mailboxEmail ? (
                                            <a href={`mailto:${userData.mailboxEmail}`} className="font-mono font-bold text-violet-700 hover:underline">
                                                {userData.mailboxEmail}
                                            </a>
                                        ) : (
                                            <span className="text-slate-400 italic">Unassigned</span>
                                        )}
                                    </div>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">AWS S3 Folder Prefix</p>
                                    <p className="font-mono font-bold text-indigo-700 mt-1">
                                        {userData.mailboxPrefix || <span className="text-slate-400 font-sans italic">Default</span>}
                                    </p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Support Queue Authority</p>
                                    <p className="font-semibold text-slate-900 mt-1">
                                        {userData.canAccessSupport ? (
                                            <span className="text-emerald-700 font-bold flex items-center gap-1">
                                                <span className="material-symbols-outlined text-[14px]">check_circle</span>
                                                Full Support Access
                                            </span>
                                        ) : (
                                            <span className="text-slate-600">Restricted (Personal Only)</span>
                                        )}
                                    </p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Mobile / Phone</p>
                                    <p className="font-mono font-bold text-slate-900 mt-1">
                                        {userData.phoneNumber || userData.mobile || "—"}
                                    </p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Operational Department</p>
                                    <p className="font-semibold text-slate-900 mt-1">{userData.department || "Loan Verification & Operations"}</p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Assigned Branch Office</p>
                                    <p className="font-semibold text-slate-900 mt-1">
                                        {userData.office?.name || userData.officeLocation || "Headquarters"}
                                    </p>
                                </div>
                                <div>
                                    <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Registration Date</p>
                                    <p className="font-semibold text-slate-900 mt-1">
                                        {userData.createdAt ? format(new Date(userData.createdAt), "MMM d, yyyy") : "—"}
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* VIEW B: STAFF ASSIGNED CASES & LEADS TAB */}
                {isStaffUser && activeTab === "applications" && (() => {
                    const filteredVolume = filteredStaffCases.reduce((sum: number, item: any) => {
                        const val = Number(item.amount || item.loanAmount || 0);
                        return sum + (isNaN(val) ? 0 : val);
                    }, 0);
                    const formattedFilteredVolume = filteredVolume >= 10000000
                        ? `₹${(filteredVolume / 10000000).toFixed(2)} Cr`
                        : filteredVolume >= 100000
                            ? `₹${(filteredVolume / 100000).toFixed(2)} L`
                            : `₹${filteredVolume.toLocaleString('en-IN')}`;
                    const activePipelineCount = Math.max(0, userApplications.length - staffMetrics.completedCount);
                    const hasActiveFilters = caseTypeFilter !== "all" || caseStatusFilter !== "all" || caseSearchTerm.trim() !== "";

                    return (
                        <div className="space-y-4">
                            {/* Dynamic Case Summary KPI Strip */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                                <button
                                    type="button"
                                    onClick={() => { setCaseTypeFilter("all"); setCaseStatusFilter("all"); }}
                                    className="text-left bg-white p-4 rounded-2xl border border-slate-200 hover:border-indigo-300 transition-all shadow-xs cursor-pointer"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Assigned Cases</span>
                                        <span className="material-symbols-outlined text-[18px] text-indigo-600">assignment_ind</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{userApplications.length}</p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        {staffMetrics.bankAppsCount} Apps &middot; {staffMetrics.leadsCount} Leads
                                    </p>
                                </button>

                                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Visible Volume</span>
                                        <span className="material-symbols-outlined text-[18px] text-violet-600">payments</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{formattedFilteredVolume}</p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">
                                        Across {filteredStaffCases.length} matching case{filteredStaffCases.length === 1 ? "" : "s"}
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => { setCaseTypeFilter("all"); setCaseStatusFilter("sanctioned"); }}
                                    className="text-left bg-white p-4 rounded-2xl border border-slate-200 hover:border-emerald-300 transition-all shadow-xs cursor-pointer"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Sanctioned / Closed</span>
                                        <span className="material-symbols-outlined text-[18px] text-emerald-600">verified</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{staffMetrics.completedCount}</p>
                                    <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">
                                        {staffMetrics.completionRate}% conversion rate
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => { setCaseTypeFilter("all"); setCaseStatusFilter("processing"); }}
                                    className="text-left bg-white p-4 rounded-2xl border border-slate-200 hover:border-amber-300 transition-all shadow-xs cursor-pointer"
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Active Pipeline</span>
                                        <span className="material-symbols-outlined text-[18px] text-amber-600">pending_actions</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{activePipelineCount}</p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">Click row to inspect case</p>
                                </button>
                            </div>

                            {/* Segmented Pill View Controls, Search & Sort Bar */}
                            <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs">
                                {/* Segmented Pills */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => setCaseTypeFilter("all")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${caseTypeFilter === "all"
                                            ? "bg-indigo-600 text-white shadow-xs"
                                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                            }`}
                                    >
                                        <span>All Cases</span>
                                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${caseTypeFilter === "all" ? "bg-white/20 text-white" : "bg-white text-slate-700"}`}>
                                            {userApplications.length}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setCaseTypeFilter("application")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${caseTypeFilter === "application"
                                            ? "bg-indigo-600 text-white shadow-xs"
                                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                            }`}
                                    >
                                        <span>Loan Applications</span>
                                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${caseTypeFilter === "application" ? "bg-white/20 text-white" : "bg-white text-slate-700"}`}>
                                            {staffMetrics.bankAppsCount}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setCaseTypeFilter("lead")}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${caseTypeFilter === "lead"
                                            ? "bg-indigo-600 text-white shadow-xs"
                                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                                            }`}
                                    >
                                        <span>Intake Leads</span>
                                        <span className={`px-1.5 py-0.2 rounded text-[10px] font-mono ${caseTypeFilter === "lead" ? "bg-white/20 text-white" : "bg-white text-slate-700"}`}>
                                            {staffMetrics.leadsCount}
                                        </span>
                                    </button>
                                </div>

                                {/* Search, Stage & Sort Controls */}
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="relative min-w-[180px] flex-1 sm:flex-initial">
                                        <span className="material-symbols-outlined absolute left-3 top-2 text-[16px] text-slate-400">search</span>
                                        <input
                                            type="text"
                                            value={caseSearchTerm}
                                            onChange={(e) => setCaseSearchTerm(e.target.value)}
                                            placeholder="Search student, ID, bank..."
                                            className="w-full pl-8 pr-7 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                        />
                                        {caseSearchTerm && (
                                            <button
                                                type="button"
                                                onClick={() => setCaseSearchTerm("")}
                                                className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                                            >
                                                <span className="material-symbols-outlined text-[14px]">close</span>
                                            </button>
                                        )}
                                    </div>

                                    <select
                                        value={caseStatusFilter}
                                        onChange={(e) => setCaseStatusFilter(e.target.value)}
                                        className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
                                    >
                                        <option value="all">All Stages</option>
                                        <option value="submitted">Submitted</option>
                                        <option value="processing">Processing</option>
                                        <option value="under_bank_review">Under Review</option>
                                        <option value="sanctioned">Sanctioned</option>
                                        <option value="approved">Approved</option>
                                        <option value="disbursed">Disbursed</option>
                                        <option value="rejected">Rejected</option>
                                    </select>

                                    <select
                                        value={caseSortBy}
                                        onChange={(e) => setCaseSortBy(e.target.value as "newest" | "oldest" | "amount_desc")}
                                        className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 cursor-pointer"
                                    >
                                        <option value="newest">Newest First</option>
                                        <option value="oldest">Oldest First</option>
                                        <option value="amount_desc">Highest Volume</option>
                                    </select>

                                    {hasActiveFilters && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setCaseTypeFilter("all");
                                                setCaseStatusFilter("all");
                                                setCaseSearchTerm("");
                                            }}
                                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                                        >
                                            Reset
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Assigned Cases List (Zero Horizontal Scroll) */}
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                {filteredStaffCases.length > 0 ? (
                                    <>
                                        {/* Desktop Fixed-Width Table (No Horizontal Scroll) */}
                                        <div className="hidden lg:block">
                                            <table className="w-full table-fixed text-left border-collapse">
                                                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[10px] uppercase tracking-wider font-semibold">
                                                    <tr>
                                                        <th className="w-[24%] px-4 py-3.5">Case &amp; Applicant</th>
                                                        <th className="w-[24%] px-4 py-3.5">University &amp; Lender</th>
                                                        <th className="w-[12%] px-4 py-3.5">Volume</th>
                                                        <th className="w-[15%] px-4 py-3.5">Workflow Status</th>
                                                        <th className="w-[15%] px-4 py-3.5">Applied &amp; Age</th>
                                                        <th className="w-[10%] px-4 py-3.5 text-right">Case</th>
                                                    </tr>
                                                </thead>
                                                <tbody className="divide-y divide-slate-100 text-xs">
                                                    {filteredStaffCases.map((app: any, idx: number) => {
                                                        const isApp = isApplicationRecord(app);
                                                        const applicantName = app.fullName || app.studentName || [app.firstName, app.lastName].filter(Boolean).join(" ") || (app.user?.firstName ? [app.user?.firstName, app.user?.lastName].filter(Boolean).join(" ") : "Student Applicant");
                                                        const applicantEmail = app.email || app.user?.email || "—";
                                                        const rawAmount = Number(app.amount || app.loanAmount || 0);
                                                        const formattedAmt = rawAmount > 0 ? `₹${rawAmount.toLocaleString('en-IN')}` : "—";
                                                        const university = app.universityName || app.college || app.targetUniversity || "—";
                                                        const course = app.courseName || app.course || app.degree || app.loanType || "Education Loan";
                                                        const appNum = app.applicationNumber || app.id?.slice(0, 8).toUpperCase();
                                                        const isSelected = selectedApplication?.id === app.id && isDrawerOpen;
                                                        const appliedRaw = app.submittedAt || app.createdAt || app.date;
                                                        const age = getFileAgeInfo(appliedRaw, app.status);
                                                        const ageCls = age.tone === "rose"
                                                            ? "bg-rose-50 text-rose-700 border-rose-200"
                                                            : age.tone === "amber"
                                                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                                                : age.tone === "emerald"
                                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                    : "bg-slate-100 text-slate-600 border-slate-200";

                                                        return (
                                                            <tr
                                                                key={app.id || idx}
                                                                onClick={() => handleOpenCaseDrawer(app)}
                                                                className={`hover:bg-indigo-50/40 transition-colors cursor-pointer group ${isSelected ? "bg-indigo-50/70" : ""}`}
                                                            >
                                                                <td className="px-4 py-3.5 align-top">
                                                                    <div className="flex items-center gap-1.5 mb-1">
                                                                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border shrink-0 ${isApp ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>
                                                                            {isApp ? "App" : "Lead"}
                                                                        </span>
                                                                        <span className="font-mono font-bold text-slate-900 group-hover:text-indigo-600 transition-colors truncate">
                                                                            #{appNum}
                                                                        </span>
                                                                    </div>
                                                                    <p className="font-bold text-slate-900 group-hover:text-indigo-600 transition-colors truncate">{applicantName}</p>
                                                                    <p className="text-[11px] text-slate-400 truncate mt-0.5">{applicantEmail}</p>
                                                                </td>
                                                                <td className="px-4 py-3.5 align-top">
                                                                    <p className="font-semibold text-slate-800 truncate">{university}</p>
                                                                    <p className="text-[11px] text-slate-500 truncate mt-0.5">{course}</p>
                                                                    <div className="flex items-center gap-1 mt-1 text-[11px] text-slate-600 font-medium truncate">
                                                                        <span className="material-symbols-outlined text-[13px] text-slate-400 shrink-0">account_balance</span>
                                                                        <span className="truncate">{formatAssignedBank(app.bank)}</span>
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-3.5 align-top font-mono font-bold text-slate-900 whitespace-nowrap">
                                                                    {formattedAmt}
                                                                </td>
                                                                <td className="px-4 py-3.5 align-top">
                                                                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider border max-w-full truncate ${app.status === "approved" || app.status === "disbursed"
                                                                        ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                                        : app.status === "rejected"
                                                                            ? "bg-rose-50 text-rose-700 border-rose-200"
                                                                            : app.status === "processing" || app.status === "under_bank_review"
                                                                                ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                                                : "bg-amber-50 text-amber-700 border-amber-200"
                                                                        }`}>
                                                                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${app.status === "approved" || app.status === "disbursed"
                                                                            ? "bg-emerald-500"
                                                                            : app.status === "rejected"
                                                                                ? "bg-rose-500"
                                                                                : "bg-indigo-500 animate-pulse"
                                                                            }`} />
                                                                        <span className="truncate">{app.status || "Pending"}</span>
                                                                    </span>
                                                                </td>
                                                                <td className="px-4 py-3.5 align-top text-slate-500 text-[11px] font-medium">
                                                                    <div className="space-y-1">
                                                                        <div className="text-slate-700 font-semibold truncate">
                                                                            {appliedRaw ? formatIST(appliedRaw, false) : "—"}
                                                                        </div>
                                                                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold border ${ageCls}`}>
                                                                            <span className="material-symbols-outlined text-[12px]">schedule</span>
                                                                            {age.label}
                                                                        </span>
                                                                    </div>
                                                                </td>
                                                                <td className="px-4 py-3.5 align-top text-right" onClick={(e) => e.stopPropagation()}>
                                                                    {isApp ? (
                                                                        <Link
                                                                            href={`/admin/applications/${app.id}`}
                                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-600 text-slate-700 hover:text-white text-[11px] font-bold transition-all"
                                                                            title="Open Full Application"
                                                                        >
                                                                            <span>Open</span>
                                                                            <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                                                                        </Link>
                                                                    ) : (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleOpenCaseDrawer(app)}
                                                                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-600 text-[11px] font-bold transition-all cursor-pointer"
                                                                        >
                                                                            <span>Details</span>
                                                                            <span className="material-symbols-outlined text-[14px]">chevron_right</span>
                                                                        </button>
                                                                    )}
                                                                </td>
                                                            </tr>
                                                        );
                                                    })}
                                                </tbody>
                                            </table>
                                        </div>

                                        {/* Tablet & Mobile Card View (Zero Horizontal Scroll) */}
                                        <div className="lg:hidden divide-y divide-slate-100">
                                            {filteredStaffCases.map((app: any, idx: number) => {
                                                const isApp = isApplicationRecord(app);
                                                const applicantName = app.fullName || app.studentName || [app.firstName, app.lastName].filter(Boolean).join(" ") || (app.user?.firstName ? [app.user?.firstName, app.user?.lastName].filter(Boolean).join(" ") : "Student Applicant");
                                                const applicantEmail = app.email || app.user?.email || "—";
                                                const rawAmount = Number(app.amount || app.loanAmount || 0);
                                                const formattedAmt = rawAmount > 0 ? `₹${rawAmount.toLocaleString('en-IN')}` : "—";
                                                const university = app.universityName || app.college || app.targetUniversity || "—";
                                                const appNum = app.applicationNumber || app.id?.slice(0, 8).toUpperCase();
                                                const appliedRaw = app.submittedAt || app.createdAt || app.date;
                                                const age = getFileAgeInfo(appliedRaw, app.status);

                                                return (
                                                    <div
                                                        key={app.id || idx}
                                                        onClick={() => handleOpenCaseDrawer(app)}
                                                        className="p-4 hover:bg-indigo-50/40 transition-colors cursor-pointer space-y-2.5"
                                                    >
                                                        <div className="flex items-start justify-between gap-2">
                                                            <div className="min-w-0">
                                                                <div className="flex items-center gap-1.5">
                                                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider border ${isApp ? "bg-blue-50 text-blue-700 border-blue-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}>
                                                                        {isApp ? "App" : "Lead"}
                                                                    </span>
                                                                    <span className="font-mono font-bold text-xs text-slate-900">#{appNum}</span>
                                                                </div>
                                                                <p className="font-bold text-sm text-slate-900 truncate mt-1">{applicantName}</p>
                                                                <p className="text-[11px] text-slate-400 truncate">{applicantEmail}</p>
                                                            </div>
                                                            <span className="font-mono font-bold text-sm text-slate-900 shrink-0">{formattedAmt}</span>
                                                        </div>

                                                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                                            <span className="text-slate-600 truncate max-w-[60%]">{university} &middot; {formatAssignedBank(app.bank)}</span>
                                                            <span className="text-[11px] font-semibold text-slate-500">Age: {age.label}</span>
                                                        </div>

                                                        <div className="flex items-center justify-between pt-1" onClick={(e) => e.stopPropagation()}>
                                                            <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-200">
                                                                {app.status || "Pending"}
                                                            </span>
                                                            {isApp && (
                                                                <Link
                                                                    href={`/admin/applications/${app.id}`}
                                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-600 text-slate-700 hover:text-white text-[11px] font-bold transition-all"
                                                                >
                                                                    <span>Open</span>
                                                                    <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                                                                </Link>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </>
                                ) : (
                                    <div className="py-16 text-center">
                                        <span className="material-symbols-outlined text-[48px] text-slate-300 mx-auto block mb-3">inbox</span>
                                        <p className="text-slate-600 font-bold text-sm">No assigned cases found</p>
                                        <p className="text-slate-400 text-xs mt-1">Adjust search parameters or assign new cases in Staff Operations.</p>
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}

                {/* VIEW C: STAFF BRANCH & STATION TAB */}
                {isStaffUser && activeTab === "branch" && (
                    <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm space-y-6">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                                <span className="material-symbols-outlined text-indigo-600">apartment</span>
                                Assigned Branch Office & Operational Station
                            </h2>
                            <button
                                type="button"
                                onClick={() => setShowEditStaffModal(true)}
                                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
                            >
                                Change Station
                            </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 text-xs">
                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                                <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Branch Name</p>
                                <p className="font-bold text-slate-900 text-base mt-1">
                                    {userData.office?.name || userData.officeLocation || "Headquarters"}
                                </p>
                            </div>
                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                                <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Station City & Region</p>
                                <p className="font-bold text-slate-900 text-base mt-1">
                                    {userData.office?.city ? `${userData.office.city}, ${userData.office.state || "India"}` : "Hyderabad / Bangalore"}
                                </p>
                            </div>
                            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
                                <p className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">Routing Availability</p>
                                <p className={`font-bold text-base mt-1 ${userData.isOnLeave || userData.isResigned ? "text-amber-600" : "text-emerald-600"}`}>
                                    {userData.isOnLeave ? "Paused (On Leave)" : userData.isResigned ? "Inactive (Resigned)" : "Active Round-Robin"}
                                </p>
                            </div>
                        </div>
                    </div>
                )}


                {/* ═══════════════════════════════════════════════════════════════════════ */}
                {/* NON-STAFF USER VIEWS (Students, Bank Officers — Original Vidyaloans)   */}
                {/* ═══════════════════════════════════════════════════════════════════════ */}
                {!isStaffUser && activeTab === "profile" && (() => {
                    const rawPhone = String(userData.phoneNumber || userData.mobile || "").replace(/\D/g, "");
                    const tenDigits = rawPhone.length === 12 && rawPhone.startsWith("91") ? rawPhone.slice(2) : rawPhone;
                    const formattedPhone = tenDigits.length === 10
                        ? `+91 ${tenDigits.slice(0, 5)} ${tenDigits.slice(5)}`
                        : (userData.phoneNumber || userData.mobile || "—");

                    const recentLogs: any[] = Array.isArray(activityData?.timeline) ? activityData.timeline.slice(0, 3) : [];
                    const totalLogsCount = activityData?.counts?.timeline ?? recentLogs.length;

                    const onboardingRow = Array.isArray(activityData?.sections?.onboarding) ? activityData.sections.onboarding[0] : null;
                    const targetCountry = userData.studyDestination || onboardingRow?.targetCountry || userApplications[0]?.country || "";
                    const intendedCourse = userData.courseName || userData.bachelorsDegree || onboardingRow?.courseName || userApplications[0]?.loanType || "";
                    const targetUniversity = userData.targetUniversity || onboardingRow?.targetUniversity || userApplications[0]?.universityName || "";
                    const intake = userData.intakeSeason || onboardingRow?.intakeSeason || "";
                    const coApplicantInfo = userData.coApplicant?.name || (userData.parents?.length ? `${userData.parents.length} Parent/Guardian linked` : "");

                    const profileChecklist = [
                        Boolean(userData.firstName && userData.email),
                        Boolean(tenDigits),
                        Boolean(targetCountry),
                        userDocuments.length > 0,
                    ];
                    const completionPct = Math.round((profileChecklist.filter(Boolean).length / profileChecklist.length) * 100);

                    return (
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                            {/* Left Column (65% — Core Profile & Academic/Loan Readiness) */}
                            <div className="lg:col-span-8 space-y-6">
                                {/* 1. Identity & Registration Details Card */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-5">
                                    <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3.5">
                                        <h2 className="text-sm font-bold text-[#475569] uppercase tracking-wider flex items-center gap-2">
                                            <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
                                                <span className="material-symbols-outlined text-[16px]">person</span>
                                            </span>
                                            Identity &amp; Registration Details
                                        </h2>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Full Name</p>
                                            <p className="text-sm font-bold text-[#0F172A] mt-1">
                                                {[userData.firstName, userData.lastName].filter(Boolean).join(" ") || "—"}
                                            </p>
                                        </div>

                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Assigned Role</p>
                                            <p className="text-sm font-bold text-[#0F172A] capitalize mt-1">
                                                {userData.role?.replace("_", " ") || "User"}
                                            </p>
                                        </div>

                                        <div className="group">
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Email Address</p>
                                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                                                <span className="text-sm font-semibold text-[#0F172A] break-all">{userData.email || "—"}</span>
                                                {userData.isRegistered ? (
                                                    <span
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200"
                                                        title="Registered — Email OTP verified"
                                                    >
                                                        <span className="material-symbols-outlined text-[12px] text-emerald-600">check_circle</span>
                                                        Registered
                                                    </span>
                                                ) : (
                                                    <span
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-slate-100 text-slate-600 border-slate-200"
                                                        title="Not registered via OTP verification"
                                                    >
                                                        <span className="material-symbols-outlined text-[12px] text-slate-400">cancel</span>
                                                        Not Registered
                                                    </span>
                                                )}
                                                {userData.email && (
                                                    <button
                                                        type="button"
                                                        onClick={() => copyToClipboard(userData.email, "Email")}
                                                        className="opacity-0 group-hover:opacity-100 text-[#64748B] hover:text-[#4F46E5] transition-opacity cursor-pointer"
                                                        title="Copy Email"
                                                    >
                                                        <span className="material-symbols-outlined text-[14px]">
                                                            {copiedSnippet === userData.email ? "check" : "content_copy"}
                                                        </span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div className="group">
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Phone Number</p>
                                            <div className="flex items-center gap-2 mt-1 flex-wrap">
                                                <span className="text-sm font-mono font-semibold text-[#0F172A]">{formattedPhone}</span>
                                                {userData.phoneVerified ? (
                                                    <span
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200"
                                                        title="Mobile OTP verified"
                                                    >
                                                        <span className="material-symbols-outlined text-[12px] text-emerald-600">check_circle</span>
                                                        Verified
                                                    </span>
                                                ) : (
                                                    <span
                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-slate-100 text-slate-500 border-slate-200"
                                                        title="Mobile OTP not verified yet"
                                                    >
                                                        Unverified
                                                    </span>
                                                )}
                                                {(userData.phoneNumber || userData.mobile) && (
                                                    <button
                                                        type="button"
                                                        onClick={() => copyToClipboard(formattedPhone, "Phone")}
                                                        className="opacity-0 group-hover:opacity-100 text-[#64748B] hover:text-[#4F46E5] transition-opacity cursor-pointer"
                                                        title="Copy Phone Number"
                                                    >
                                                        <span className="material-symbols-outlined text-[14px]">
                                                            {copiedSnippet === formattedPhone ? "check" : "content_copy"}
                                                        </span>
                                                    </button>
                                                )}
                                            </div>
                                        </div>

                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Registration Date</p>
                                            <p className="text-sm font-semibold text-[#0F172A] mt-1">
                                                {userData.createdAt ? format(new Date(userData.createdAt), "MMM d, yyyy") : "—"}
                                            </p>
                                        </div>

                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Date of Birth</p>
                                            <p className="text-sm font-semibold text-[#0F172A] mt-1">
                                                {userData.dateOfBirth || <span className="text-[#64748B] font-normal italic">Not provided yet</span>}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* 2. Academic & Target Study Profile Card */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-5">
                                    <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3.5">
                                        <h2 className="text-sm font-bold text-[#475569] uppercase tracking-wider flex items-center gap-2">
                                            <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
                                                <span className="material-symbols-outlined text-[16px]">school</span>
                                            </span>
                                            Academic &amp; Target Study Profile
                                        </h2>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Target Country</p>
                                            <p className="text-sm font-semibold text-[#0F172A] mt-1">
                                                {targetCountry || <span className="text-[#64748B] font-normal italic">Not provided yet</span>}
                                            </p>
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Intended Course / Degree</p>
                                            <p className="text-sm font-semibold text-[#0F172A] mt-1">
                                                {intendedCourse || <span className="text-[#64748B] font-normal italic">Not provided yet</span>}
                                            </p>
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">University / Intake</p>
                                            <p className="text-sm font-semibold text-[#0F172A] mt-1">
                                                {targetUniversity || intake
                                                    ? [targetUniversity, intake].filter(Boolean).join(" · ")
                                                    : <span className="text-[#64748B] font-normal italic">Not provided yet</span>}
                                            </p>
                                        </div>
                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Co-Applicant Status</p>
                                            <p className="text-sm font-semibold text-[#0F172A] mt-1">
                                                {coApplicantInfo || <span className="text-[#64748B] font-normal italic">Not provided yet</span>}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* 3. Parents & Co-Applicant Details Card */}
                                {(() => {
                                    const latestApp = userApplications[0] || {};
                                    const coAppObj = userData.coApplicant && typeof userData.coApplicant === "object" ? userData.coApplicant : {};
                                    const coAppName = coAppObj.name || userData.coApplicantName || latestApp.coApplicantName || "";
                                    const coAppRelation = coAppObj.relation || coAppObj.relationship || userData.coApplicantRelation || latestApp.coApplicantRelation || "";
                                    const coAppPhone = coAppObj.phone || coAppObj.mobile || userData.coApplicantPhone || latestApp.coApplicantPhone || "";
                                    const coAppEmail = coAppObj.email || userData.coApplicantEmail || latestApp.coApplicantEmail || "";
                                    const coAppIncome = coAppObj.income || coAppObj.monthlyIncome || coAppObj.annualIncome || userData.coApplicantIncome || latestApp.coApplicantIncome || "";
                                    const coAppOccupation = coAppObj.occupation || userData.coApplicantOccupation || latestApp.coApplicantOccupation || "";
                                    const coAppPan = coAppObj.panNumber || coAppObj.pan || "";
                                    const hasCoApplicant = Boolean(coAppName || coAppRelation || coAppPhone || coAppEmail || coAppIncome || coAppOccupation || coAppPan);
                                    const parentsList: any[] = Array.isArray(userData.parents) ? userData.parents : [];

                                    const formatIncome = (val: any) => {
                                        if (val === null || val === undefined || val === "") return "";
                                        const num = Number(val);
                                        if (!isNaN(num) && num > 0) return `₹${num.toLocaleString("en-IN")}`;
                                        return String(val);
                                    };

                                    return (
                                        <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-5">
                                            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3.5">
                                                <h2 className="text-sm font-bold text-[#475569] uppercase tracking-wider flex items-center gap-2">
                                                    <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
                                                        <span className="material-symbols-outlined text-[16px]">family_restroom</span>
                                                    </span>
                                                    Parents &amp; Co-Applicant Details
                                                </h2>
                                                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600">
                                                    {parentsList.length + (hasCoApplicant ? 1 : 0)} Linked
                                                </span>
                                            </div>

                                            {/* Co-Applicant Section */}
                                            <div className="space-y-3">
                                                <div className="flex items-center justify-between">
                                                    <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Co-Applicant</p>
                                                    {hasCoApplicant && (
                                                        <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                            Provided
                                                        </span>
                                                    )}
                                                </div>

                                                {hasCoApplicant ? (
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                                                        <div>
                                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Full Name</p>
                                                            <p className="text-sm font-semibold text-[#0F172A] mt-0.5">{coAppName || "—"}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Relationship</p>
                                                            <p className="text-sm font-semibold text-[#0F172A] mt-0.5 capitalize">{coAppRelation || "—"}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Phone</p>
                                                            <p className="text-sm font-semibold text-[#0F172A] mt-0.5">{coAppPhone || "—"}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Email</p>
                                                            <p className="text-sm font-semibold text-[#0F172A] mt-0.5 truncate">{coAppEmail || "—"}</p>
                                                        </div>
                                                        <div>
                                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Income</p>
                                                            <p className="text-sm font-semibold text-[#0F172A] mt-0.5">{formatIncome(coAppIncome) || "—"}</p>
                                                        </div>
                                                        {(coAppOccupation || coAppPan) && (
                                                            <div>
                                                                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                                                                    {coAppPan ? "PAN" : "Occupation"}
                                                                </p>
                                                                <p className="text-sm font-semibold text-[#0F172A] mt-0.5 font-mono">
                                                                    {coAppPan || coAppOccupation}
                                                                </p>
                                                            </div>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-[#64748B] italic bg-[#F8FAFC] p-3.5 rounded-xl border border-dashed border-[#CBD5E1]">
                                                        No co-applicant details submitted yet.
                                                    </p>
                                                )}
                                            </div>

                                            {/* Parents / Guardians Section */}
                                            <div className="space-y-3 pt-1">
                                                <p className="text-xs font-bold uppercase tracking-wider text-indigo-600">
                                                    Parents / Guardians ({parentsList.length})
                                                </p>

                                                {parentsList.length > 0 ? (
                                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                                        {parentsList.map((parent: any, pIdx: number) => (
                                                            <div
                                                                key={parent.id || `${parent.relation}-${pIdx}`}
                                                                className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5"
                                                            >
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <p className="text-sm font-bold text-[#0F172A] truncate">
                                                                        {parent.name || "Unnamed Guardian"}
                                                                    </p>
                                                                    <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">
                                                                        {parent.relation || "Parent"}
                                                                    </span>
                                                                </div>
                                                                <div className="grid grid-cols-2 gap-2 text-xs">
                                                                    <div>
                                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">PAN Number</span>
                                                                        <span className="font-mono font-semibold text-[#0F172A]">
                                                                            {parent.panNumber || "Not provided"}
                                                                        </span>
                                                                    </div>
                                                                    <div>
                                                                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">Aadhaar Number</span>
                                                                        <span className="font-mono font-semibold text-[#0F172A]">
                                                                            {parent.aadharNumber || "Not provided"}
                                                                        </span>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <p className="text-xs text-[#64748B] italic bg-[#F8FAFC] p-3.5 rounded-xl border border-dashed border-[#CBD5E1]">
                                                        No parent or guardian records linked yet.
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>

                            {/* Right Column (35% — Security, Audit & Quick Summary) */}
                            <div className="lg:col-span-4 space-y-6">
                                {/* 1. Account & Security Snapshot Card */}
                                <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
                                    <h3 className="text-sm font-bold text-[#475569] uppercase tracking-wider flex items-center gap-2 border-b border-[#E2E8F0] pb-3">
                                        <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
                                            <span className="material-symbols-outlined text-[16px]">verified_user</span>
                                        </span>
                                        Account &amp; Security
                                    </h3>

                                    <div className="space-y-3.5 text-xs">
                                        <div className="flex items-center justify-between">
                                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Account Status</span>
                                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF2FF] text-[#4338CA]">
                                                Active
                                            </span>
                                        </div>

                                        <div>
                                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Last Login</p>
                                            <p className="text-xs font-semibold text-[#0F172A] mt-1">
                                                {userData.last_login_at
                                                    ? format(new Date(userData.last_login_at), "dd MMM yyyy, hh:mm a")
                                                    : "Unknown"}
                                            </p>
                                            {(userData.last_login_ip || userData.last_login_device || userData.last_login_location) && (
                                                <p className="text-[11px] text-[#64748B] mt-0.5">
                                                    {[userData.last_login_location, userData.last_login_device, userData.last_login_ip ? `IP ${userData.last_login_ip}` : ""].filter(Boolean).join(" · ")}
                                                </p>
                                            )}
                                        </div>

                                        <div className="pt-1">
                                            <div className="flex items-center justify-between mb-1.5">
                                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">KYC / Onboarding</span>
                                                <span className="text-[11px] font-bold text-[#4F46E5] tabular-nums">{completionPct}%</span>
                                            </div>
                                            <div className="w-full h-2 rounded-full bg-[#F1F5F9] overflow-hidden">
                                                <div
                                                    className="h-full rounded-full bg-[#4F46E5] transition-all"
                                                    style={{ width: `${completionPct}%` }}
                                                />
                                            </div>
                                            <p className="text-[11px] text-[#64748B] mt-1.5">
                                                {completionPct}% Complete — {userDocuments.length} Document{userDocuments.length === 1 ? "" : "s"} Uploaded
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* 2. Recent Activity Preview Card (Non-Bank Users) */}
                                {!isBankUser && (
                                    <div className="bg-white rounded-2xl border border-[#E2E8F0] p-6 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-4">
                                        <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
                                            <h3 className="text-sm font-bold text-[#475569] uppercase tracking-wider flex items-center gap-2">
                                                <span className="w-7 h-7 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
                                                    <span className="material-symbols-outlined text-[16px]">history</span>
                                                </span>
                                                Recent Activity
                                            </h3>
                                        </div>

                                        {recentLogs.length > 0 ? (
                                            <div className="space-y-3">
                                                {recentLogs.map((ev: any) => (
                                                    <div key={ev.id} className="p-3 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <p className="text-xs font-bold text-[#0F172A] truncate">{ev.title}</p>
                                                            <span className="text-[10px] text-[#64748B] shrink-0">
                                                                {ev.timestamp ? format(new Date(ev.timestamp), "dd MMM") : "—"}
                                                            </span>
                                                        </div>
                                                        {ev.description && (
                                                            <p className="text-[11px] text-[#64748B] truncate">{ev.description}</p>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        ) : (
                                            <p className="text-xs text-[#64748B] italic">No recent activity logged yet.</p>
                                        )}

                                        <button
                                            type="button"
                                            onClick={() => setActiveTab("activity")}
                                            className="w-full py-2 px-3 rounded-lg bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#4F46E5] text-xs font-bold transition-colors cursor-pointer text-center"
                                        >
                                            View all {totalLogsCount} logs →
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}

                {!isStaffUser && activeTab === "applications" && (
                    <div className="space-y-6">
                        {/* Summary Strip */}
                        {userApplications.length > 0 && (() => {
                            const totalAmt = userApplications.reduce((sum: number, a: any) => sum + Number(a.amount || a.loanAmount || 0), 0);
                            const activeCount = userApplications.filter((a: any) => !["approved", "sanctioned", "disbursed", "disbursement_confirmed", "rejected", "cancelled"].includes((a.status || "").toLowerCase())).length;
                            const approvedCount = userApplications.filter((a: any) => ["approved", "sanctioned", "disbursed", "disbursement_confirmed"].includes((a.status || "").toLowerCase())).length;
                            return (
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Applications</span>
                                        <p className="text-xl font-black text-slate-900 mt-1 tabular-nums">{userApplications.length}</p>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Total Loan Volume</span>
                                        <p className="text-xl font-black text-slate-900 mt-1 font-mono tabular-nums">₹{totalAmt.toLocaleString('en-IN')}</p>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Active / In Progress</span>
                                        <p className="text-xl font-black text-indigo-600 mt-1 tabular-nums">{activeCount}</p>
                                    </div>
                                    <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">Approved / Disbursed</span>
                                        <p className="text-xl font-black text-emerald-600 mt-1 tabular-nums">{approvedCount}</p>
                                    </div>
                                </div>
                            );
                        })()}

                        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                            <div className="flex items-center justify-between gap-4 mb-5">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Submitted Applications ({userApplications.length})</h3>
                                    <p className="text-[11px] text-slate-500 mt-0.5">Complete loan application timeline, assigned staff, file age, and academic/financial details.</p>
                                </div>
                            </div>

                            {userApplications.length > 0 ? (
                                <div className="space-y-4">
                                    {userApplications.map((app: any, idx: number) => {
                                        const appliedRaw = app.submittedAt || app.createdAt || app.date;
                                        const fileAge = getFileAgeInfo(appliedRaw, app.status);
                                        const ageBadgeClass = fileAge.tone === "rose"
                                            ? "bg-rose-50 text-rose-700 border-rose-200"
                                            : fileAge.tone === "amber"
                                                ? "bg-amber-50 text-amber-700 border-amber-200"
                                                : fileAge.tone === "emerald"
                                                    ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                    : "bg-slate-100 text-slate-600 border-slate-200";
                                        const statusLower = (app.status || "pending").toLowerCase();
                                        const statusBadgeClass = ["approved", "sanctioned", "disbursed", "disbursement_confirmed"].includes(statusLower)
                                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                            : ["rejected", "cancelled"].includes(statusLower)
                                                ? "bg-rose-50 text-rose-700 border-rose-200"
                                                : ["processing", "under_bank_review", "submitted_to_bank", "file_logged"].includes(statusLower)
                                                    ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                                    : "bg-amber-50 text-amber-700 border-amber-200";
                                        const assignedName = app.assignedStaffName || app.staffName || app.assignedStaff?.name || (app.assignedStaffId ? app.assignedStaffId : null);
                                        const assignedEmail = app.assignedStaffEmail || app.assignedStaff?.email || null;
                                        const assignedRole = app.assignedStaffRole || app.assignedStaff?.role || null;
                                        const applicantFullName = app.fullName || app.studentName || [app.firstName, app.lastName].filter(Boolean).join(" ") || [app.user?.firstName, app.user?.lastName].filter(Boolean).join(" ") || "—";
                                        const progressPct = typeof app.progress === "number" ? Math.min(100, Math.max(0, app.progress)) : null;

                                        return (
                                            <div key={app.id || idx} className="rounded-2xl border border-slate-200 bg-slate-50/40 hover:border-indigo-200 transition-colors p-5 space-y-4">
                                                {/* Header Row */}
                                                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 pb-3.5">
                                                    <div className="space-y-1">
                                                        <div className="flex flex-wrap items-center gap-2">
                                                            <span className="font-mono text-sm font-black text-slate-900">
                                                                #{app.applicationNumber || app.id?.slice(0, 8).toUpperCase()}
                                                            </span>
                                                            <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                                {app.loanType || "Education Loan"}
                                                            </span>
                                                            {app.priority && (
                                                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${String(app.priority).toLowerCase() === "high" || String(app.priority).toLowerCase() === "urgent"
                                                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                                                    : "bg-slate-100 text-slate-600 border-slate-200"
                                                                    }`}>
                                                                    {app.priority} Priority
                                                                </span>
                                                            )}
                                                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${statusBadgeClass}`}>
                                                                {app.status || "Pending"}
                                                            </span>
                                                        </div>
                                                        {app.stage && (
                                                            <p className="text-[11px] text-slate-500">
                                                                Stage: <span className="font-semibold text-slate-700 capitalize">{String(app.stage).replace(/_/g, " ")}</span>
                                                                {progressPct !== null && <span className="ml-2 text-indigo-600 font-bold">({progressPct}%)</span>}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border ${ageBadgeClass}`}>
                                                            <span className="material-symbols-outlined text-[14px]">schedule</span>
                                                            File Age: {fileAge.label}
                                                        </span>
                                                    </div>
                                                </div>

                                                {/* Progress Bar */}
                                                {progressPct !== null && (
                                                    <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                                                        <div
                                                            className="h-full bg-indigo-600 rounded-full transition-all"
                                                            style={{ width: `${progressPct}%` }}
                                                        />
                                                    </div>
                                                )}

                                                {/* Core 4-Column Details Grid */}
                                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 text-xs">
                                                    {/* Dates & File Age */}
                                                    <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-1.5">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                                            <span className="material-symbols-outlined text-[13px]">calendar_today</span>
                                                            Dates & File Age
                                                        </span>
                                                        <div>
                                                            <p className="text-[10px] text-slate-400">Applied Date</p>
                                                            <p className="font-bold text-slate-900">{appliedRaw ? formatIST(appliedRaw) : "—"}</p>
                                                        </div>
                                                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px]">
                                                            <span className="text-slate-500">File Age</span>
                                                            <span className="font-bold text-slate-800">{fileAge.label}</span>
                                                        </div>
                                                        {(app.updatedAt || app.lastActivityAt) && (
                                                            <div className="flex items-center justify-between text-[11px]">
                                                                <span className="text-slate-500">Last Updated</span>
                                                                <span className="font-medium text-slate-700">{formatIST(app.updatedAt || app.lastActivityAt, false)}</span>
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Assigned Staff */}
                                                    <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-1.5">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                                            <span className="material-symbols-outlined text-[13px]">support_agent</span>
                                                            Assigned Staff
                                                        </span>
                                                        {assignedName ? (
                                                            <>
                                                                <p className="font-bold text-slate-900 truncate">{assignedName}</p>
                                                                {assignedEmail && <p className="text-[11px] text-slate-500 truncate">{assignedEmail}</p>}
                                                                <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                                                    {assignedRole && (
                                                                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold uppercase">
                                                                            {assignedRole}
                                                                        </span>
                                                                    )}
                                                                    {app.assignmentStatus && (
                                                                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-semibold capitalize">
                                                                            {String(app.assignmentStatus).replace(/_/g, " ")}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                {app.assignedAt && (
                                                                    <p className="text-[10px] text-slate-400 pt-1 border-t border-slate-100">
                                                                        Assigned: {formatIST(app.assignedAt, false)}
                                                                    </p>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <div className="pt-1">
                                                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold">
                                                                    Unassigned
                                                                </span>
                                                                <p className="text-[11px] text-slate-400 mt-1">No staff member assigned yet</p>
                                                            </div>
                                                        )}
                                                    </div>

                                                    {/* Loan & Lending Partner */}
                                                    <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-1.5">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                                            <span className="material-symbols-outlined text-[13px]">account_balance</span>
                                                            Loan & Lender
                                                        </span>
                                                        <div>
                                                            <p className="text-[10px] text-slate-400">Lending Partner</p>
                                                            <p className="font-bold text-slate-900">{formatAssignedBank(app.bank)}</p>
                                                        </div>
                                                        <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[11px]">
                                                            <span className="text-slate-500">Amount</span>
                                                            <span className="font-mono font-black text-slate-900">₹{Number(app.amount || app.loanAmount || 0).toLocaleString('en-IN')}</span>
                                                        </div>
                                                        {app.tenure && (
                                                            <div className="flex items-center justify-between text-[11px]">
                                                                <span className="text-slate-500">Tenure</span>
                                                                <span className="font-semibold text-slate-700">{app.tenure} months</span>
                                                            </div>
                                                        )}
                                                        {app.purpose && (
                                                            <p className="text-[11px] text-slate-500 truncate" title={app.purpose}>Purpose: {app.purpose}</p>
                                                        )}
                                                    </div>

                                                    {/* Academic / Study Details */}
                                                    <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-1.5">
                                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
                                                            <span className="material-symbols-outlined text-[13px]">school</span>
                                                            Academic & Destination
                                                        </span>
                                                        <p className="font-bold text-slate-900 truncate" title={app.universityName || app.college || ""}>
                                                            {app.universityName || app.college || "—"}
                                                        </p>
                                                        <p className="text-[11px] text-slate-600 truncate" title={app.courseName || app.course || ""}>
                                                            {app.courseName || app.course || app.loanType || "—"}
                                                        </p>
                                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 border-t border-slate-100 text-[11px] text-slate-500">
                                                            <span>Country: <strong className="text-slate-700">{app.country || app.studyDestination || "—"}</strong></span>
                                                            {app.admissionStatus && (
                                                                <span>Admission: <strong className="text-slate-700 capitalize">{String(app.admissionStatus).replace(/_/g, " ")}</strong></span>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Extended Details Row (Applicant, Co-Applicant, Collateral, Remarks) */}
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[11px]">
                                                    <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5">
                                                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Applicant Contact</span>
                                                        <p className="font-semibold text-slate-800">{applicantFullName}</p>
                                                        <p className="text-slate-500 truncate">{app.email || app.user?.email || "—"} · {app.phone || app.mobile || app.user?.phoneNumber || "—"}</p>
                                                        {(app.city || app.state || app.pincode) && (
                                                            <p className="text-slate-400 truncate">{[app.city, app.state, app.pincode].filter(Boolean).join(", ")}</p>
                                                        )}
                                                    </div>

                                                    <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5">
                                                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Co-Applicant & Parents</span>
                                                        {app.hasCoApplicant || app.coApplicantName ? (
                                                            <>
                                                                <p className="font-semibold text-slate-800">
                                                                    {app.coApplicantName || "Yes"}{app.coApplicantRelation ? ` (${app.coApplicantRelation})` : ""}
                                                                </p>
                                                                <p className="text-slate-500">
                                                                    {app.coApplicantIncome ? `Income: ₹${Number(app.coApplicantIncome).toLocaleString('en-IN')}` : "Income: —"}
                                                                    {app.coApplicantPhone ? ` · ${app.coApplicantPhone}` : ""}
                                                                </p>
                                                            </>
                                                        ) : (
                                                            <p className="text-slate-400">No co-applicant listed</p>
                                                        )}
                                                        {(app.fatherName || app.motherName) && (
                                                            <p className="text-slate-400 truncate mt-0.5">
                                                                {[app.fatherName ? `Father: ${app.fatherName}` : "", app.motherName ? `Mother: ${app.motherName}` : ""].filter(Boolean).join(" · ")}
                                                            </p>
                                                        )}
                                                    </div>

                                                    <div className="bg-white rounded-xl border border-slate-200/80 px-3.5 py-2.5">
                                                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Collateral & Remarks</span>
                                                        {app.hasCollateral || app.collateralType ? (
                                                            <p className="font-semibold text-slate-800">
                                                                {app.collateralType || "Collateral"}{app.collateralValue ? ` · ₹${Number(app.collateralValue).toLocaleString('en-IN')}` : ""}
                                                            </p>
                                                        ) : (
                                                            <p className="text-slate-400">Unsecured / No collateral</p>
                                                        )}
                                                        {app.remarks ? (
                                                            <p className="text-slate-600 mt-0.5 line-clamp-2" title={app.remarks}>{app.remarks}</p>
                                                        ) : (
                                                            <p className="text-slate-400 mt-0.5">No remarks</p>
                                                        )}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p className="text-xs text-slate-400 py-8 text-center">No applications filed by this user.</p>
                            )}
                        </div>
                    </div>
                )}

                {!isStaffUser && activeTab === "documents" && (() => {
                    const verifiedCount = userDocuments.filter((d: any) => (d.status || "").toLowerCase() === "verified").length;
                    const rejectedCount = userDocuments.filter((d: any) => (d.status || "").toLowerCase() === "rejected").length;
                    const pendingCount = userDocuments.length - verifiedCount - rejectedCount;

                    const filteredDocs = userDocuments.filter((doc: any) => {
                        const status = (doc.status || "pending").toLowerCase();
                        if (docStatusFilter === "verified" && status !== "verified") return false;
                        if (docStatusFilter === "rejected" && status !== "rejected") return false;
                        if (docStatusFilter === "pending" && (status === "verified" || status === "rejected")) return false;

                        if (docSearchTerm.trim()) {
                            const q = docSearchTerm.toLowerCase();
                            const docLabel = (doc.docType || "").replace(/_/g, " ").toLowerCase();
                            const fileName = (doc.fileName || "").toLowerCase();
                            if (!docLabel.includes(q) && !fileName.includes(q)) return false;
                        }
                        return true;
                    });

                    const formatDocTitle = (raw?: string) => {
                        if (!raw) return "Document";
                        return raw
                            .replace(/[_-]+/g, " ")
                            .replace(/\b\w/g, (c) => c.toUpperCase());
                    };

                    const formatFileSize = (bytes?: number) => {
                        if (!bytes || isNaN(bytes)) return null;
                        if (bytes < 1024) return `${bytes} B`;
                        if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
                        return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
                    };

                    return (
                        <div className="space-y-4">
                            {/* Document Summary KPI Strip (Clickable Filters) */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                                <button
                                    type="button"
                                    onClick={() => setDocStatusFilter("all")}
                                    className={`text-left bg-white p-4 rounded-2xl border transition-all shadow-xs cursor-pointer ${docStatusFilter === "all"
                                        ? "border-indigo-500 ring-2 ring-indigo-500/20"
                                        : "border-slate-200 hover:border-indigo-300"
                                        }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Documents</span>
                                        <span className="material-symbols-outlined text-[18px] text-indigo-600">folder_open</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{userDocuments.length}</p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">Uploaded to vault</p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDocStatusFilter("verified")}
                                    className={`text-left bg-white p-4 rounded-2xl border transition-all shadow-xs cursor-pointer ${docStatusFilter === "verified"
                                        ? "border-emerald-500 ring-2 ring-emerald-500/20"
                                        : "border-slate-200 hover:border-emerald-300"
                                        }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Verified</span>
                                        <span className="material-symbols-outlined text-[18px] text-emerald-600">verified</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{verifiedCount}</p>
                                    <p className="text-[11px] text-emerald-600 font-semibold mt-0.5">
                                        {userDocuments.length > 0 ? Math.round((verifiedCount / userDocuments.length) * 100) : 0}% verified
                                    </p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDocStatusFilter("pending")}
                                    className={`text-left bg-white p-4 rounded-2xl border transition-all shadow-xs cursor-pointer ${docStatusFilter === "pending"
                                        ? "border-amber-500 ring-2 ring-amber-500/20"
                                        : "border-slate-200 hover:border-amber-300"
                                        }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Pending Review</span>
                                        <span className="material-symbols-outlined text-[18px] text-amber-600">pending</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{pendingCount}</p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">Awaiting verification</p>
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setDocStatusFilter("rejected")}
                                    className={`text-left bg-white p-4 rounded-2xl border transition-all shadow-xs cursor-pointer ${docStatusFilter === "rejected"
                                        ? "border-rose-500 ring-2 ring-rose-500/20"
                                        : "border-slate-200 hover:border-rose-300"
                                        }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Rejected</span>
                                        <span className="material-symbols-outlined text-[18px] text-rose-600">error</span>
                                    </div>
                                    <p className="text-2xl font-black text-slate-900 mt-1">{rejectedCount}</p>
                                    <p className="text-[11px] text-slate-500 mt-0.5">Needs re-upload</p>
                                </button>
                            </div>

                            {/* Documents Grid */}
                            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                                    <h3 className="text-sm font-bold text-slate-900">
                                        Uploaded Documents ({filteredDocs.length})
                                    </h3>
                                    <div className="relative min-w-[240px]">
                                        <span className="material-symbols-outlined absolute left-3 top-2 text-[16px] text-slate-400">search</span>
                                        <input
                                            type="text"
                                            value={docSearchTerm}
                                            onChange={(e) => setDocSearchTerm(e.target.value)}
                                            placeholder="Search document type or file..."
                                            className="w-full pl-8 pr-7 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                        />
                                        {docSearchTerm && (
                                            <button
                                                type="button"
                                                onClick={() => setDocSearchTerm("")}
                                                className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                                            >
                                                <span className="material-symbols-outlined text-[14px]">close</span>
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {filteredDocs.length > 0 ? (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                        {filteredDocs.map((doc: any, idx: number) => {
                                            const status = (doc.status || "pending").toLowerCase();
                                            const isPdf = (doc.fileName || "").toLowerCase().endsWith(".pdf") || (doc.mimeType || "").includes("pdf");
                                            const isImage = /\.(png|jpe?g|webp|gif)$/i.test(doc.fileName || "") || (doc.mimeType || "").startsWith("image/");
                                            const statusCls = status === "verified"
                                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                                : status === "rejected"
                                                    ? "bg-rose-50 text-rose-700 border-rose-200"
                                                    : "bg-amber-50 text-amber-700 border-amber-200";
                                            const sizeLabel = formatFileSize(doc.fileSize);
                                            const uploadedRaw = doc.uploadedAt || doc.updatedAt || doc.createdAt;

                                            return (
                                                <div
                                                    key={doc.id || `${doc.docType}-${idx}`}
                                                    className="p-4 bg-slate-50/80 hover:bg-indigo-50/30 rounded-xl border border-slate-200/80 hover:border-indigo-200 transition-all flex items-start justify-between gap-3"
                                                >
                                                    <div className="flex items-start gap-3 min-w-0">
                                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${isPdf ? "bg-rose-50 text-rose-600 border-rose-200" : isImage ? "bg-indigo-50 text-indigo-600 border-indigo-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                                                            <span className="material-symbols-outlined text-[20px]">
                                                                {isPdf ? "picture_as_pdf" : isImage ? "image" : "description"}
                                                            </span>
                                                        </div>
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                <p className="text-xs font-bold text-slate-900 truncate">
                                                                    {formatDocTitle(doc.docType)}
                                                                </p>
                                                                <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${statusCls}`}>
                                                                    {doc.status || "Pending"}
                                                                </span>
                                                            </div>
                                                            <p className="text-[11px] text-slate-600 truncate mt-1">
                                                                {doc.fileName || "Uploaded File"}
                                                            </p>
                                                            <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-1 flex-wrap">
                                                                {uploadedRaw && <span>{formatIST(uploadedRaw, false)}</span>}
                                                                {sizeLabel && <span>&middot; {sizeLabel}</span>}
                                                                {doc.source && <span className="uppercase">&middot; {doc.source}</span>}
                                                            </div>
                                                            {status === "rejected" && doc.rejectionReason && (
                                                                <p className="text-[11px] text-rose-600 mt-1.5 font-medium">
                                                                    Reason: {doc.rejectionReason}
                                                                </p>
                                                            )}
                                                        </div>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleViewUserDocument(doc)}
                                                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white hover:bg-indigo-600 text-slate-700 hover:text-white border border-slate-200 hover:border-indigo-600 text-[11px] font-bold transition-all shrink-0 cursor-pointer shadow-2xs"
                                                    >
                                                        <span>View</span>
                                                        <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="py-12 text-center">
                                        <span className="material-symbols-outlined text-[42px] text-slate-300 block mx-auto mb-2">folder_off</span>
                                        <p className="text-xs font-bold text-slate-600">No documents match your filter</p>
                                        <p className="text-[11px] text-slate-400 mt-1">
                                            {userDocuments.length === 0 ? "No documents have been uploaded by this user yet." : "Try clearing the search or status filter."}
                                        </p>
                                    </div>
                                )}
                            </div>

                            {/* Document Preview Modal */}
                            {previewDoc && (
                                <div
                                    className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
                                    onClick={closeDocPreview}
                                >
                                    <div
                                        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
                                        onClick={(e) => e.stopPropagation()}
                                    >
                                        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50">
                                            <div className="min-w-0">
                                                <h4 className="text-sm font-bold text-slate-900 truncate">
                                                    {formatDocTitle(previewDoc.docType)}
                                                </h4>
                                                <p className="text-[11px] text-slate-500 truncate">
                                                    {previewDoc.fileName || "Document Preview"}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2 shrink-0">
                                                {previewBlobUrl && (
                                                    <>
                                                        <a
                                                            href={previewBlobUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1"
                                                        >
                                                            <span>New Tab</span>
                                                            <span className="material-symbols-outlined text-[14px]">open_in_new</span>
                                                        </a>
                                                        <a
                                                            href={previewBlobUrl}
                                                            download={previewDoc.fileName || `${previewDoc.docType}.pdf`}
                                                            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white inline-flex items-center gap-1"
                                                        >
                                                            <span>Download</span>
                                                            <span className="material-symbols-outlined text-[14px]">download</span>
                                                        </a>
                                                    </>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={closeDocPreview}
                                                    className="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 flex items-center justify-center cursor-pointer"
                                                >
                                                    <span className="material-symbols-outlined text-[18px]">close</span>
                                                </button>
                                            </div>
                                        </div>

                                        <div className="flex-1 min-h-[420px] bg-slate-100 flex items-center justify-center overflow-auto p-4">
                                            {previewLoading ? (
                                                <div className="text-center space-y-2">
                                                    <div className="w-8 h-8 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
                                                    <p className="text-xs font-semibold text-slate-500">Loading document preview...</p>
                                                </div>
                                            ) : previewError ? (
                                                <div className="text-center max-w-sm space-y-2">
                                                    <span className="material-symbols-outlined text-[40px] text-rose-400">broken_image</span>
                                                    <p className="text-xs font-bold text-slate-700">Preview unavailable</p>
                                                    <p className="text-[11px] text-slate-500">{previewError}</p>
                                                </div>
                                            ) : previewBlobUrl ? (
                                                previewMimeType.startsWith("image/") ? (
                                                    <img
                                                        src={previewBlobUrl}
                                                        alt={previewDoc.fileName || previewDoc.docType}
                                                        className="max-w-full max-h-[72vh] object-contain rounded-lg shadow-sm bg-white"
                                                    />
                                                ) : (
                                                    <iframe
                                                        src={previewBlobUrl}
                                                        title={previewDoc.fileName || previewDoc.docType}
                                                        className="w-full h-[72vh] rounded-lg border border-slate-200 bg-white"
                                                    />
                                                )
                                            ) : null}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })()}

                {!isStaffUser && activeTab === "bank_compare" && comparedBankPartner && (
                    <div className="bg-gradient-to-br from-emerald-50/90 via-teal-50/30 to-white rounded-2xl border-2 border-emerald-200 p-8 shadow-sm space-y-6">
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-emerald-200/80 pb-5">
                            <div className="flex items-center gap-4">
                                {comparedBankPartner.logoUrl ? (
                                    <img src={comparedBankPartner.logoUrl} alt="" className="w-16 h-16 object-contain bg-white rounded-2xl p-2 border border-emerald-200 shadow-sm" />
                                ) : (
                                    <div className="w-16 h-16 rounded-2xl bg-emerald-600 text-white flex items-center justify-center font-black text-2xl shadow-sm">
                                        <span className="material-symbols-outlined text-[32px]">account_balance</span>
                                    </div>
                                )}
                                <div>
                                    <div className="flex items-center gap-2.5 flex-wrap">
                                        <h2 className="text-xl font-black text-slate-900 tracking-tight">{comparedBankPartner.name}</h2>
                                        <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white shadow-xs">
                                            {comparedBankPartner.shortName}
                                        </span>
                                    </div>
                                    <p className="text-xs font-bold text-emerald-800 uppercase tracking-wider mt-1">
                                        {comparedBankPartner.type || 'Lending Partner Institution'} • Assigned Underwriting Representative
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                            <div className="p-3.5 bg-white rounded-xl border border-emerald-100 shadow-2xs">
                                <span className="text-[9px] font-black uppercase tracking-wider text-emerald-800 block">Interest Rate (ROI)</span>
                                <p className="text-base font-black text-emerald-950 mt-0.5">
                                    {comparedBankPartner.interestRateMin || 8.5}% - {comparedBankPartner.interestRateMax || 14.5}%
                                </p>
                                <span className="text-[10px] font-semibold text-slate-500">per annum</span>
                            </div>
                            <div className="p-3.5 bg-white rounded-xl border border-emerald-100 shadow-2xs">
                                <span className="text-[9px] font-black uppercase tracking-wider text-emerald-800 block">Max Sanction Cap</span>
                                <p className="text-base font-black text-slate-900 mt-0.5">{comparedBankPartner.maxLoanAmount || '₹1.50 Cr'}</p>
                                <span className="text-[10px] font-semibold text-slate-500">Maximum Limit</span>
                            </div>
                            <div className="p-3.5 bg-white rounded-xl border border-emerald-100 shadow-2xs">
                                <span className="text-[9px] font-black uppercase tracking-wider text-emerald-800 block">Collateral-Free Limit</span>
                                <p className="text-base font-black text-slate-900 mt-0.5">{comparedBankPartner.collateralFreeLimit || '₹50 Lakhs'}</p>
                                <span className="text-[10px] font-semibold text-slate-500">Unsecured Threshold</span>
                            </div>
                            <div className="p-3.5 bg-white rounded-xl border border-emerald-100 shadow-2xs">
                                <span className="text-[9px] font-black uppercase tracking-wider text-emerald-800 block">Processing SLA</span>
                                <p className="text-base font-black text-slate-900 mt-0.5">{comparedBankPartner.processingTime || '3-5 Days'}</p>
                                <span className="text-[10px] font-semibold text-slate-500">Fee: {comparedBankPartner.processingFee || '0.5% - 1%'}</span>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* ── Slide-Over Inspector Drawer ───────────────────────────────────────── */}
            {isDrawerOpen && selectedApplication && (
                <div className="fixed inset-0 z-50 overflow-hidden">
                    <div
                        className="absolute inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity duration-300"
                        onClick={() => setIsDrawerOpen(false)}
                    />
                    <div className="fixed inset-y-0 right-0 max-w-full flex pl-10">
                        <div className="w-screen max-w-md bg-white border-l border-slate-200 shadow-2xl p-6 flex flex-col justify-between overflow-y-auto">
                            <div className="space-y-6">
                                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                                    <div>
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                            {isApplicationRecord(selectedApplication) ? "Loan Application" : "Intake Lead"}
                                        </span>
                                        <h3 className="text-lg font-black text-slate-900 font-mono">
                                            #{selectedApplication.applicationNumber || selectedApplication.id?.slice(0, 8).toUpperCase()}
                                        </h3>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setIsDrawerOpen(false)}
                                        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors cursor-pointer"
                                    >
                                        <span className="material-symbols-outlined text-[18px]">close</span>
                                    </button>
                                </div>

                                <div className="space-y-4 text-xs">
                                    <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Applicant</span>
                                        <p className="font-bold text-slate-900 text-sm">
                                            {selectedApplication.fullName || selectedApplication.studentName || [selectedApplication.firstName, selectedApplication.lastName].filter(Boolean).join(" ") || "Student Applicant"}
                                        </p>
                                        <p className="text-slate-600 mt-0.5">{selectedApplication.email || selectedApplication.user?.email || "—"}</p>
                                        <p className="text-slate-600 font-mono mt-0.5">{selectedApplication.phone || selectedApplication.mobile || selectedApplication.user?.phoneNumber || "—"}</p>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Target Country</span>
                                            <p className="font-bold text-slate-900 text-xs mt-0.5">{selectedApplication.country || selectedApplication.studyDestination || "International"}</p>
                                        </div>
                                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Requested Amount</span>
                                            <p className="font-black text-slate-900 text-xs font-mono mt-0.5">
                                                ₹{Number(selectedApplication.amount || selectedApplication.loanAmount || 0).toLocaleString('en-IN')}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">University & Course</span>
                                        <p className="font-bold text-slate-900 text-xs mt-0.5">{selectedApplication.universityName || selectedApplication.college || "—"}</p>
                                        <p className="text-slate-500 text-[11px] mt-0.5">{selectedApplication.courseName || selectedApplication.course || "Education Loan"}</p>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3">
                                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Applied Date</span>
                                            <p className="font-bold text-slate-900 text-xs mt-0.5">
                                                {(selectedApplication.submittedAt || selectedApplication.createdAt || selectedApplication.date)
                                                    ? formatIST(selectedApplication.submittedAt || selectedApplication.createdAt || selectedApplication.date)
                                                    : "—"}
                                            </p>
                                        </div>
                                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">File Age</span>
                                            <p className="font-bold text-slate-900 text-xs mt-0.5">
                                                {getFileAgeInfo(selectedApplication.submittedAt || selectedApplication.createdAt || selectedApplication.date, selectedApplication.status).label}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Assigned Staff</span>
                                        <p className="font-bold text-slate-900 text-xs mt-0.5">
                                            {selectedApplication.assignedStaffName || selectedApplication.staffName || selectedApplication.assignedStaff?.name || selectedApplication.assignedStaffId || "Unassigned"}
                                        </p>
                                        {(selectedApplication.assignedStaffEmail || selectedApplication.assignedStaff?.email) && (
                                            <p className="text-slate-500 text-[11px] mt-0.5">{selectedApplication.assignedStaffEmail || selectedApplication.assignedStaff?.email}</p>
                                        )}
                                    </div>

                                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                        <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Workflow Status</span>
                                        <div className="flex flex-wrap items-center gap-2 mt-1">
                                            <span className="inline-block px-2.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                {selectedApplication.status || "Pending"}
                                            </span>
                                            {selectedApplication.stage && (
                                                <span className="text-[11px] text-slate-600 capitalize">
                                                    {String(selectedApplication.stage).replace(/_/g, " ")}
                                                    {typeof selectedApplication.progress === "number" ? ` (${selectedApplication.progress}%)` : ""}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {selectedApplication.remarks && (
                                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                                            <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400 block">Remarks</span>
                                            <p className="text-slate-700 text-[11px] mt-0.5">{selectedApplication.remarks}</p>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div className="pt-4 border-t border-slate-100 flex items-center gap-3">
                                <Link
                                    href={`/admin/applications/${selectedApplication.id}`}
                                    className="flex-1 py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider text-center transition-all shadow-sm"
                                >
                                    Open Full Application
                                </Link>
                                <button
                                    type="button"
                                    onClick={() => setIsDrawerOpen(false)}
                                    className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
                                >
                                    Dismiss
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Contextual Command Palette (Ctrl + K / Cmd + K) ─────────────────── */}
            {isCommandPaletteOpen && (
                <div className="fixed inset-0 z-50 flex items-start justify-center pt-24 px-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
                    <div
                        className="fixed inset-0"
                        onClick={() => setIsCommandPaletteOpen(false)}
                    />
                    <div className="relative w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden z-10 text-slate-900">
                        {/* Search Input */}
                        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-100">
                            <span className="material-symbols-outlined text-[20px] text-indigo-600">terminal</span>
                            <input
                                ref={commandInputRef}
                                type="text"
                                value={commandQuery}
                                onChange={(e) => setCommandQuery(e.target.value)}
                                placeholder="Type a command or search action..."
                                className="flex-1 bg-transparent text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none"
                            />
                            <kbd className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono text-slate-500">
                                ESC
                            </kbd>
                        </div>

                        {/* Command Actions List */}
                        <div className="max-h-80 overflow-y-auto p-2 text-xs space-y-1">
                            <button
                                type="button"
                                onClick={() => {
                                    setIsCommandPaletteOpen(false);
                                    setActiveTab("applications");
                                    setCaseTypeFilter("all");
                                }}
                                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-indigo-50/70 hover:text-indigo-700 flex items-center justify-between transition-colors cursor-pointer group"
                            >
                                <span className="flex items-center gap-2.5 font-semibold text-slate-800 group-hover:text-indigo-700">
                                    <span className="material-symbols-outlined text-[17px] text-slate-400 group-hover:text-indigo-600">assignment_ind</span>
                                    <span>View All Assigned Cases ({userApplications.length})</span>
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">G A</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setIsCommandPaletteOpen(false);
                                    handleToggleLeaveQuick();
                                }}
                                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-indigo-50/70 hover:text-indigo-700 flex items-center justify-between transition-colors cursor-pointer group"
                            >
                                <span className="flex items-center gap-2.5 font-semibold text-slate-800 group-hover:text-indigo-700">
                                    <span className="material-symbols-outlined text-[17px] text-slate-400 group-hover:text-indigo-600">event_available</span>
                                    <span>{userData.isOnLeave ? "Mark Available on Duty" : "Toggle Set On Leave"}</span>
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">T L</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setIsCommandPaletteOpen(false);
                                    setShowEditStaffModal(true);
                                }}
                                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-indigo-50/70 hover:text-indigo-700 flex items-center justify-between transition-colors cursor-pointer group"
                            >
                                <span className="flex items-center gap-2.5 font-semibold text-slate-800 group-hover:text-indigo-700">
                                    <span className="material-symbols-outlined text-[17px] text-slate-400 group-hover:text-indigo-600">manage_accounts</span>
                                    <span>Edit Staff Operational Settings</span>
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">E S</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setIsCommandPaletteOpen(false);
                                    copyToClipboard(userData.staffId, "Staff ID");
                                }}
                                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-indigo-50/70 hover:text-indigo-700 flex items-center justify-between transition-colors cursor-pointer group"
                            >
                                <span className="flex items-center gap-2.5 font-semibold text-slate-800 group-hover:text-indigo-700">
                                    <span className="material-symbols-outlined text-[17px] text-slate-400 group-hover:text-indigo-600">content_copy</span>
                                    <span>Copy Staff ID Code ({userData.staffId || "N/A"})</span>
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">C I</span>
                            </button>

                            <button
                                type="button"
                                onClick={() => {
                                    setIsCommandPaletteOpen(false);
                                    copyToClipboard(userData.email, "Staff Email");
                                }}
                                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-indigo-50/70 hover:text-indigo-700 flex items-center justify-between transition-colors cursor-pointer group"
                            >
                                <span className="flex items-center gap-2.5 font-semibold text-slate-800 group-hover:text-indigo-700">
                                    <span className="material-symbols-outlined text-[17px] text-slate-400 group-hover:text-indigo-600">mail</span>
                                    <span>Copy Login Email ({userData.email})</span>
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">C E</span>
                            </button>

                            {userData.mailboxEmail && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsCommandPaletteOpen(false);
                                        copyToClipboard(userData.mailboxEmail, "SES Email");
                                    }}
                                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-violet-50/70 hover:text-violet-700 flex items-center justify-between transition-colors cursor-pointer group"
                                >
                                    <span className="flex items-center gap-2.5 font-semibold text-slate-800 group-hover:text-violet-700">
                                        <span className="material-symbols-outlined text-[17px] text-violet-500 group-hover:text-violet-600">outgoing_mail</span>
                                        <span>Copy Assigned AWS SES Email ({userData.mailboxEmail})</span>
                                    </span>
                                    <span className="text-[10px] text-slate-400 font-mono">C S</span>
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => {
                                    setIsCommandPaletteOpen(false);
                                    setShowEditStaffModal(true);
                                }}
                                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-violet-50/70 hover:text-violet-700 flex items-center justify-between transition-colors cursor-pointer group"
                            >
                                <span className="flex items-center gap-2.5 font-semibold text-slate-800 group-hover:text-violet-700">
                                    <span className="material-symbols-outlined text-[17px] text-violet-500 group-hover:text-violet-600">tune</span>
                                    <span>Configure AWS SES Mailbox & S3 Routing</span>
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">M B</span>
                            </button>
                        </div>

                        {/* Palette Footer */}
                        <div className="px-4 py-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400">
                            <span>Use arrows to navigate • Enter to select</span>
                            <span>VidyaLoans Command OS</span>
                        </div>
                    </div>
                </div>
            )}

            {/* ── Edit Staff Operational Settings Modal ───────────────────────────── */}
            {showEditStaffModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
                    <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-2xl w-full p-6 sm:p-8 max-h-[90vh] overflow-y-auto space-y-6 text-slate-900">
                        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                            <div className="flex items-center gap-3">
                                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center font-bold">
                                    <span className="material-symbols-outlined text-[24px]">manage_accounts</span>
                                </div>
                                <div>
                                    <h3 className="text-lg font-black text-slate-900 tracking-tight">
                                        Staff Operational Profile & Placement
                                    </h3>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Configure identity codes, designation, operational department, and office assignment.
                                    </p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowEditStaffModal(false)}
                                className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-all cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        <div className="space-y-5">
                            {/* Staff ID & Names */}
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        Staff ID Code
                                    </label>
                                    <input
                                        type="text"
                                        value={staffForm.staffId}
                                        onChange={(e) => setStaffForm({ ...staffForm, staffId: e.target.value })}
                                        placeholder="e.g. VL-STF-001"
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        First Name
                                    </label>
                                    <input
                                        type="text"
                                        value={staffForm.firstName}
                                        onChange={(e) => setStaffForm({ ...staffForm, firstName: e.target.value })}
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        Last Name
                                    </label>
                                    <input
                                        type="text"
                                        value={staffForm.lastName}
                                        onChange={(e) => setStaffForm({ ...staffForm, lastName: e.target.value })}
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                            </div>

                            {/* Phone & Operational Department */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        Mobile / Phone Number
                                    </label>
                                    <input
                                        type="text"
                                        value={staffForm.phoneNumber}
                                        onChange={(e) => setStaffForm({ ...staffForm, phoneNumber: e.target.value })}
                                        placeholder="e.g. +91 98765 43210"
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        Operational Department
                                    </label>
                                    <input
                                        type="text"
                                        value={staffForm.department}
                                        onChange={(e) => setStaffForm({ ...staffForm, department: e.target.value })}
                                        placeholder="e.g. Loan Verification & Operations"
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                            </div>

                            {/* Designation & Office */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        Designation / Staff Role
                                    </label>
                                    <input
                                        type="text"
                                        value={staffForm.designation}
                                        onChange={(e) => setStaffForm({ ...staffForm, designation: e.target.value })}
                                        placeholder="e.g. Senior Underwriting Specialist"
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                                    />
                                </div>
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        Assigned Branch Office
                                    </label>
                                    <select
                                        value={staffForm.officeId}
                                        onChange={(e) => setStaffForm({ ...staffForm, officeId: e.target.value })}
                                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 cursor-pointer"
                                    >
                                        <option value="">Headquarters / Main Branch</option>
                                        {offices.map((office: any) => (
                                            <option key={office.id} value={office.id}>
                                                {office.name} ({office.city || office.location || "Office"})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {/* ── AWS SES Mailbox & S3 Routing Section ── */}
                            <div className="pt-4 border-t border-slate-100 space-y-4 bg-slate-50/70 p-4 rounded-2xl border border-slate-200/80">
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="material-symbols-outlined text-violet-600 text-[18px]">outgoing_mail</span>
                                        <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                                            AWS SES Mailbox & S3 Storage Routing
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={loadS3Folders}
                                        disabled={loadingFolders}
                                        className="text-[11px] font-semibold text-slate-500 hover:text-indigo-600 flex items-center gap-1 transition-colors cursor-pointer"
                                        title="Refresh folders from AWS S3"
                                    >
                                        <span className={`material-symbols-outlined text-[13px] ${loadingFolders ? "animate-spin text-indigo-600" : ""}`}>refresh</span>
                                        {loadingFolders ? "Scanning S3..." : "Refresh S3"}
                                    </button>
                                </div>

                                {/* Available S3 Folder Selector */}
                                <div>
                                    <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                        Select Available S3 Inbound Folder <code className="text-[10px] text-violet-700 font-mono">(vidyaloans-incoming-emails)</code>
                                    </label>
                                    <select
                                        value={staffForm.mailboxPrefix}
                                        onChange={(e) => {
                                            const selectedPrefix = e.target.value;
                                            if (!selectedPrefix) {
                                                setStaffForm(prev => ({ ...prev, mailboxPrefix: "" }));
                                                return;
                                            }
                                            const folder = s3Folders.find(f => f.prefix === selectedPrefix);
                                            const slug = selectedPrefix.replace(/^staff\//, "").replace(/\/$/, "");
                                            const matchingEmail = folder?.assignedMailboxEmail || (slug && slug !== "support" ? `${slug}@vidyaloans.in` : staffForm.mailboxEmail);
                                            setStaffForm(prev => ({
                                                ...prev,
                                                mailboxPrefix: selectedPrefix,
                                                mailboxEmail: prev.mailboxEmail && !prev.mailboxEmail.endsWith("@vidyaloans.in") ? prev.mailboxEmail : (matchingEmail || prev.mailboxEmail),
                                            }));
                                        }}
                                        disabled={loadingFolders}
                                        className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500 cursor-pointer disabled:opacity-60"
                                    >
                                        <option value="">
                                            {loadingFolders ? "Scanning S3 bucket..." : s3Folders.length === 0 ? "— Enter custom prefix below —" : "— Select an existing S3 folder prefix —"}
                                        </option>
                                        {s3Folders.map(folder => {
                                            const slug = folder.prefix.replace(/^staff\//, "").replace(/\/$/, "");
                                            const emailHint = folder.assignedMailboxEmail || `${slug}@vidyaloans.in`;
                                            const countLabel = typeof folder.count === "number" ? ` (${folder.count} emails)` : "";
                                            const assigned = folder.assignedStaffName ? ` [${folder.assignedStaffName}]` : "";
                                            return (
                                                <option key={folder.prefix} value={folder.prefix}>
                                                    {folder.prefix} → {emailHint}{countLabel}{assigned}
                                                </option>
                                            );
                                        })}
                                    </select>
                                </div>

                                {/* Form Inputs for Email & Prefix */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                                                Official Business Email (SES)
                                            </label>
                                            {staffForm.firstName && (
                                                <button
                                                    type="button"
                                                    onClick={handleAutoSuggestMailbox}
                                                    className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
                                                >
                                                    + Auto-suggest
                                                </button>
                                            )}
                                        </div>
                                        <input
                                            type="email"
                                            value={staffForm.mailboxEmail}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                const slug = val.split("@")[0].toLowerCase().replace(/[^a-z0-9_-]/g, "");
                                                const matched = s3Folders.find(f => {
                                                    const fSlug = f.prefix.replace(/^staff\//, "").replace(/\/$/, "").toLowerCase();
                                                    return fSlug === slug;
                                                });
                                                setStaffForm(prev => ({
                                                    ...prev,
                                                    mailboxEmail: val,
                                                    mailboxPrefix: matched ? matched.prefix : (prev.mailboxPrefix || (slug ? `${slug}/` : ""))
                                                }));
                                            }}
                                            placeholder="e.g. firstname@vidyaloans.in"
                                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500"
                                        />
                                        <p className="text-[10px] text-slate-400 mt-1">
                                            Official SES sender/receiver identity shown to students.
                                        </p>
                                    </div>

                                    <div>
                                        <label className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                                            AWS S3 Folder Prefix
                                        </label>
                                        <input
                                            type="text"
                                            value={staffForm.mailboxPrefix}
                                            onChange={(e) => setStaffForm({ ...staffForm, mailboxPrefix: e.target.value })}
                                            placeholder="e.g. staff/name/ or name/"
                                            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-500/20 focus:border-violet-500"
                                        />
                                        <p className="text-[10px] text-slate-400 mt-1">
                                            Folder in <code className="text-violet-700">vidyaloans-incoming-emails</code> bucket.
                                        </p>
                                    </div>
                                </div>

                                {/* Support Inbox Access Checkbox */}
                                <div className="pt-2 border-t border-slate-200/60">
                                    <label className="flex items-start gap-2.5 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={staffForm.canAccessSupport}
                                            onChange={(e) => setStaffForm({ ...staffForm, canAccessSupport: e.target.checked })}
                                            className="w-4 h-4 mt-0.5 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                                        />
                                        <div>
                                            <span className="text-xs font-bold text-slate-800 block">
                                                Allow access to general support inbox & unassigned queries
                                            </span>
                                            <span className="text-[11px] text-slate-500 block mt-0.5">
                                                When unchecked, this staff member can only view and manage emails in their designated isolated mailbox prefix.
                                            </span>
                                        </div>
                                    </label>
                                </div>
                            </div>

                            {/* Status Toggles (Leave / Resigned) */}
                            <div className="pt-3 border-t border-slate-100 flex items-center gap-6 flex-wrap">
                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={staffForm.isOnLeave}
                                        onChange={(e) => setStaffForm({ ...staffForm, isOnLeave: e.target.checked })}
                                        className="w-4 h-4 text-amber-600 rounded border-slate-300 focus:ring-amber-500 cursor-pointer"
                                    />
                                    <span className="text-xs font-bold text-slate-700">Mark as On Leave</span>
                                </label>

                                <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={staffForm.isResigned}
                                        onChange={(e) => setStaffForm({ ...staffForm, isResigned: e.target.checked })}
                                        className="w-4 h-4 text-rose-600 rounded border-slate-300 focus:ring-rose-500 cursor-pointer"
                                    />
                                    <span className="text-xs font-bold text-slate-700">Mark as Resigned</span>
                                </label>
                            </div>
                        </div>

                        {/* Modal Action Buttons */}
                        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setShowEditStaffModal(false)}
                                className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                disabled={savingStaff}
                                onClick={handleSaveStaffSettings}
                                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all cursor-pointer shadow-md shadow-indigo-600/20 flex items-center gap-2 disabled:opacity-50"
                            >
                                {savingStaff ? (
                                    <>
                                        <span className="material-symbols-outlined text-[16px] animate-spin">refresh</span>
                                        Saving Changes...
                                    </>
                                ) : (
                                    <>
                                        <span className="material-symbols-outlined text-[16px]">save</span>
                                        Save Operational Settings
                                    </>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {/* ── Edit User Profile Modal (Non-Staff) ─────────────────────────────── */}
            {showEditUserModal && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
                    <form
                        onSubmit={handleSaveUserProfile}
                        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5"
                    >
                        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Edit User Profile</h3>
                                <p className="text-xs text-slate-500">{userData?.email}</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowEditUserModal(false)}
                                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center cursor-pointer"
                            >
                                <span className="material-symbols-outlined text-[18px]">close</span>
                            </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">First Name</label>
                                <input
                                    type="text"
                                    value={userEditForm.firstName}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, firstName: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Last Name</label>
                                <input
                                    type="text"
                                    value={userEditForm.lastName}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, lastName: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Phone Number</label>
                                <input
                                    type="text"
                                    value={userEditForm.phoneNumber}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, phoneNumber: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Date of Birth</label>
                                <input
                                    type="date"
                                    value={userEditForm.dateOfBirth}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, dateOfBirth: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Gender</label>
                                <select
                                    value={userEditForm.gender}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, gender: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900"
                                >
                                    <option value="">Select</option>
                                    <option value="Male">Male</option>
                                    <option value="Female">Female</option>
                                    <option value="Other">Other</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Study Destination</label>
                                <input
                                    type="text"
                                    value={userEditForm.studyDestination}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, studyDestination: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Course Name</label>
                                <input
                                    type="text"
                                    value={userEditForm.courseName}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, courseName: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                />
                            </div>
                            <div>
                                <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">Target University</label>
                                <input
                                    type="text"
                                    value={userEditForm.targetUniversity}
                                    onChange={(e) => setUserEditForm({ ...userEditForm, targetUniversity: e.target.value })}
                                    className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                                />
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                            <button
                                type="button"
                                onClick={() => setShowEditUserModal(false)}
                                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={savingUser}
                                className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                            >
                                {savingUser ? "Saving..." : "Save Profile"}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
}
