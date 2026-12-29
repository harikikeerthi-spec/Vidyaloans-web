"use client";

import { useUserDossier } from "../DossierContext";
import CallRecordingsTab from "@/components/Caller/CallRecordingsTab";

export default function StaffUserCallRecordingsPage() {
    const { userData } = useUserDossier();

    const fullName =
        [userData?.firstName, userData?.lastName].filter(Boolean).join(" ") ||
        userData?.name ||
        userData?.email ||
        "Student";

    return (
        <CallRecordingsTab
            phoneNumber={userData?.phoneNumber || userData?.mobile}
            leadId={userData?.id}
            studentName={fullName}
        />
    );
}
