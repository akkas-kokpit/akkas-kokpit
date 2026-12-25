"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";

import {
  CheckupForm,
  EMPTY_CHECKUP,
} from "@/app/(dashboard)/_components/screens/checkup/checkup-form";
import { ApiError } from "@/lib/api";
import { openPublicForm, submitPublicForm } from "@/lib/checkup-links";

type State =
  | { status: "loading" }
  | { status: "ready"; token: string; companyName: string }
  | { status: "sent" }
  | { status: "error"; message: string };

const INVALID_MESSAGE =
  "Bu link geçersiz, iptal edilmiş ya da form daha önce gönderilmiş.";

export function PublicCheckupForm() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    const token = window.location.hash.slice(1);

    (token ? openPublicForm(token) : Promise.reject(new Error(INVALID_MESSAGE)))
      .then(({ companyName }) => {
        if (cancelled) return;
        setState({ status: "ready", token, companyName: companyName ?? "" });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({
          status: "error",
          message:
            error instanceof ApiError || !token
              ? (error as Error).message
              : "Form açılamadı. Lütfen sayfayı yenileyin.",
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "ready") {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-6 sm:px-6">
        <CheckupForm
          initialId={null}
          initialValues={{ ...EMPTY_CHECKUP, companyName: state.companyName }}
          variant="customer"
          onPublicSubmit={async (values) => {
            await submitPublicForm(state.token, values);
            setState({ status: "sent" });
            window.scrollTo({ top: 0 });
          }}
        />
      </main>
    );
  }

  if (state.status === "sent") {
    return (
      <Message
        icon={<CircleCheck className="size-10 text-green-600" aria-hidden />}
        title="Formunuz bize ulaştı"
        text="Teşekkür ederiz. Bu sayfayı kapatabilirsiniz."
      />
    );
  }

  if (state.status === "error") {
    return (
      <Message
        icon={<CircleAlert className="size-10 text-amber-500" aria-hidden />}
        title="Form açılamadı"
        text={`${state.message} Yeni link için Akkaş Group'taki yetkilinizle görüşün.`}
      />
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Form yükleniyor">
      <div className="size-9 animate-spin rounded-full border-[3px] border-border border-t-foreground" />
    </div>
  );
}

function Message({ icon, title, text }: { icon: ReactNode; title: string; text: string }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
      {icon}
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{text}</p>
    </main>
  );
}
