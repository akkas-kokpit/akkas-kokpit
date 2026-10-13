"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { CircleAlert, TriangleAlert } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  assignVehicle,
  fullName,
  unassignVehicle,
  type AssignableUser,
  type Vehicle,
} from "@/lib/vehicles";

interface AssignPanelProps {
  vehicle: Vehicle;
  users: AssignableUser[];
  onCancel: () => void;
  onDone: (message: string) => void | Promise<void>;
}

export function AssignPanel({
  vehicle,
  users,
  onCancel,
  onDone,
}: AssignPanelProps) {
  const currentHolder = vehicle.currentAssignment?.user ?? null;
  const [selectedUserId, setSelectedUserId] = useState(
    currentHolder ? String(currentHolder.id) : "",
  );
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedUser = users.find((user) => String(user.id) === selectedUserId);
  const isUnchanged = !!selectedUser && selectedUser.id === currentHolder?.id;
  const userOtherVehicle =
    selectedUser?.currentVehicle &&
    selectedUser.currentVehicle.id !== vehicle.id
      ? selectedUser.currentVehicle
      : null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedUser || isUnchanged) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const result = await assignVehicle(vehicle.id, selectedUser.id);
      const released = result.releasedVehicle
        ? ` ${result.releasedVehicle.plate} artık boşta.`
        : "";

      await onDone(
        `${vehicle.plate} plakalı araç ${fullName(selectedUser)} adına atandı.${released}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Atama yapılamadı.");
      setIsSubmitting(false);
    }
  }

  async function handleUnassign() {
    if (
      !currentHolder ||
      !window.confirm(
        `${vehicle.plate} plakalı aracın ${fullName(currentHolder)} üzerindeki ataması kaldırılsın mı?`,
      )
    ) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      await unassignVehicle(vehicle.id);
      await onDone(`${vehicle.plate} plakalı araç boşa çıkarıldı.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Atama kaldırılamadı.");
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-[18px] rounded-xl border border-ring/60 bg-card p-6"
    >
      <div className="flex flex-col gap-1">
        <span className="font-mono text-xs tracking-[0.1em] text-subtle">
          {currentHolder ? "ATAMAYI DEĞİŞTİR" : "ATAMA YAP"}
        </span>
        <h2 className="text-lg font-semibold">
          {vehicle.plate} · {vehicle.brandModel}
        </h2>
        {currentHolder && (
          <p className="text-sm text-muted-foreground">
            Şu an: {fullName(currentHolder)}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="assign-user">Çalışan</Label>
        <select
          id="assign-user"
          value={selectedUserId}
          onChange={(event) => setSelectedUserId(event.target.value)}
          className="h-11 rounded-lg border border-input bg-background px-3 text-[15px]"
        >
          <option value="" disabled>
            Çalışan seç
          </option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {fullName(user)}
              {user.currentVehicle ? ` · ${user.currentVehicle.plate}` : ""}
            </option>
          ))}
        </select>
      </div>

      {userOtherVehicle && selectedUser && (
        <Warning>
          {fullName(selectedUser)} şu an {userOtherVehicle.plate} plakalı aracı
          kullanıyor. Onaylarsan o araç boşa düşecek.
        </Warning>
      )}

      {currentHolder && selectedUser && !isUnchanged && (
        <Warning>
          Bu araç şu an {fullName(currentHolder)} adına atanmış. Onaylarsan bu
          atama sona erecek.
        </Warning>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {currentHolder ? (
          <Button
            type="button"
            variant="ghost"
            onClick={handleUnassign}
            disabled={isSubmitting}
            className="h-11 text-muted-foreground"
          >
            Atamayı kaldır
          </Button>
        ) : (
          <span />
        )}

        <div className="flex gap-2.5">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
            className="h-11"
          >
            Vazgeç
          </Button>
          <Button
            type="submit"
            disabled={!selectedUser || isUnchanged || isSubmitting}
            className="h-11 font-semibold"
          >
            {isSubmitting ? "Kaydediliyor..." : "Atamayı kaydet"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <div
      role="note"
      className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-3.5 py-3 text-[13px] leading-normal text-warning"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </div>
  );
}
