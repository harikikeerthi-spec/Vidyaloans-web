"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export default function BankTasksRedirectPage() {
    const router = useRouter();

    useEffect(() => {
        router.replace("/bank/dashboard");
    }, [router]);

    return null;
}
