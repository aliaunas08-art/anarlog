import { Trans, useLingui } from "@lingui/react/macro";
import { isTauri } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useCallback, useEffect, useRef, useState } from "react";

import { commands as openerCommands } from "@anlg/plugin-opener2";
import {
  Check,
  CircleNotch,
  Copy,
  Envelope,
  Sparkle,
  X,
} from "@anlg/ui/components/icons";
import { Badge } from "@anlg/ui/components/ui/badge";
import { Button } from "@anlg/ui/components/ui/button";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
} from "@anlg/ui/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@anlg/ui/components/ui/tooltip";
import { cn } from "@anlg/utils";

import {
  removeSessionParticipant,
  useSessionParticipant,
} from "~/session/queries";
import { useTabs } from "~/store/zustand/tabs/index";
import { removeHumanSpeakerAssignments } from "~/stt/queries";

export function ParticipantChip({
  mappingId,
  enhancingHumanId,
  onEnhanceContact,
}: {
  mappingId: string;
  enhancingHumanId?: string;
  onEnhanceContact?: (humanId: string) => void;
}) {
  const details = useParticipantDetails(mappingId);

  const assignedHumanId = details?.humanId;
  const sessionId = details?.sessionId;
  const source = details?.source;

  const { remove: handleRemove, isRemoving } = useRemoveParticipant({
    mappingId,
    assignedHumanId,
    sessionId,
  });

  const handleClick = useCallback(() => {
    if (assignedHumanId) {
      useTabs.getState().openNew({
        type: "contacts",
        state: { selected: { type: "person", id: assignedHumanId } },
      });
    }
  }, [assignedHumanId]);

  if (!details || source === "excluded" || isRemoving) {
    return null;
  }

  const { humanName, humanEmail } = details;
  const displayName = humanName.trim() || humanEmail?.trim();

  if (!displayName) {
    return null;
  }

  const isEnhancing = enhancingHumanId === assignedHumanId;
  const canEnhance = Boolean(onEnhanceContact && assignedHumanId);

  return (
    <ParticipantHoverCard details={details} displayName={displayName}>
      <Badge
        variant="secondary"
        className={cn([
          "bg-foreground/10 hover:bg-foreground/15 relative flex cursor-pointer items-center gap-1 overflow-hidden px-2 py-0.5 text-xs",
          isEnhancing && "ring-ring/20 ring-1",
        ])}
        onClick={handleClick}
      >
        {isEnhancing && (
          <span
            aria-hidden="true"
            className="animate-shimmer pointer-events-none absolute inset-0 -translate-x-full bg-linear-to-r from-transparent via-white/60 to-transparent"
          />
        )}
        <span className="relative">{displayName}</span>
        {canEnhance && (
          <EnhanceContactButton
            isEnhancing={isEnhancing}
            isDisabled={Boolean(enhancingHumanId)}
            label={displayName}
            onClick={() => {
              if (assignedHumanId) {
                onEnhanceContact?.(assignedHumanId);
              }
            }}
          />
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="relative ml-0.5 h-3 w-3 p-0 hover:bg-transparent"
          onClick={(e) => {
            e.stopPropagation();
            handleRemove();
          }}
        >
          <X className="h-2.5 w-2.5" />
        </Button>
      </Badge>
    </ParticipantHoverCard>
  );
}

const HOVER_OPEN_DELAY_MS = 350;
const HOVER_CLOSE_DELAY_MS = 150;

type ParticipantDetails = NonNullable<ReturnType<typeof useParticipantDetails>>;

/**
 * Hovering a participant shows who they are and their email, with buttons
 * to copy it or start an email. Stays open while the pointer is on the card.
 */
function ParticipantHoverCard({
  details,
  displayName,
  children,
}: {
  details: ParticipantDetails;
  displayName: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const schedule = useCallback((next: boolean, delay: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(next), delay);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const hoverProps = {
    onPointerEnter: () => schedule(true, open ? 0 : HOVER_OPEN_DELAY_MS),
    onPointerLeave: () => schedule(false, HOVER_CLOSE_DELAY_MS),
  };

  const { humanName, humanEmail, humanJobTitle, orgName } = details;
  const subtitle = [humanJobTitle, orgName].filter(Boolean).join(" · ");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <span className="inline-flex" {...hoverProps}>
          {children}
        </span>
      </PopoverAnchor>
      <PopoverContent
        side="bottom"
        align="start"
        className="w-auto max-w-80 min-w-56 p-3"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        {...hoverProps}
      >
        <div className="flex flex-col gap-1">
          <div className="truncate text-sm font-medium">
            {humanName.trim() || displayName}
          </div>
          {subtitle && (
            <div className="text-muted-foreground truncate text-xs">
              {subtitle}
            </div>
          )}
          {humanEmail ? (
            <ParticipantEmailRow email={humanEmail} />
          ) : (
            <div className="text-muted-foreground mt-1 text-xs">
              <Trans>No email on file</Trans>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ParticipantEmailRow({ email }: { email: string }) {
  const { t } = useLingui();
  const [copied, setCopied] = useState(false);

  const copy = useCallback(() => {
    void (async () => {
      if (isTauri()) await writeText(email);
      else await navigator.clipboard.writeText(email);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    })().catch((error) => {
      console.error("[participants] failed to copy email", error);
    });
  }, [email]);

  return (
    <div className="mt-1 flex items-center gap-1">
      <span
        className="min-w-0 flex-1 truncate text-xs select-text"
        title={email}
      >
        {email}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-6"
        aria-label={t`Copy email`}
        title={t`Copy email`}
        onClick={copy}
      >
        {copied ? (
          <Check className="size-3.5" />
        ) : (
          <Copy className="size-3.5" />
        )}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-6"
        aria-label={t`Send email`}
        title={t`Send email`}
        onClick={() =>
          void openerCommands.openUrl(
            `mailto:${encodeURIComponent(email)}`,
            null,
          )
        }
      >
        <Envelope className="size-3.5" />
      </Button>
    </div>
  );
}

function EnhanceContactButton({
  isEnhancing,
  isDisabled,
  label,
  onClick,
}: {
  isEnhancing: boolean;
  isDisabled: boolean;
  label: string;
  onClick: () => void;
}) {
  const { t } = useLingui();
  return (
    <Tooltip delayDuration={0}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t`Enhance contact ${label}`}
          className="text-muted-foreground hover:text-foreground relative ml-0.5 h-3.5 w-3.5 p-0 hover:bg-transparent"
          disabled={isDisabled}
          onClick={(e) => {
            e.stopPropagation();
            onClick();
          }}
        >
          {isEnhancing ? (
            <CircleNotch className="h-2.5 w-2.5 animate-spin" />
          ) : (
            <Sparkle className="h-2.5 w-2.5" />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <Trans>Enhance contact</Trans>
      </TooltipContent>
    </Tooltip>
  );
}

function useParticipantDetails(mappingId: string) {
  const participant = useSessionParticipant(mappingId);

  if (!participant) {
    return null;
  }

  return {
    mappingId,
    humanId: participant.humanId,
    humanName: participant.name,
    humanEmail: participant.email || undefined,
    humanJobTitle: participant.jobTitle || undefined,
    humanLinkedinUsername: participant.linkedinUsername || undefined,
    orgId: participant.organizationId || undefined,
    orgName: participant.organizationName || undefined,
    sessionId: participant.sessionId,
    source: participant.source,
  };
}

function useRemoveParticipant({
  mappingId,
  assignedHumanId,
  sessionId,
}: {
  mappingId: string;
  assignedHumanId: string | undefined;
  sessionId: string | undefined;
}) {
  const [isRemoving, setIsRemoving] = useState(false);

  const remove = useCallback(() => {
    setIsRemoving(true);
    void (async () => {
      if (assignedHumanId && sessionId) {
        await removeHumanSpeakerAssignments(sessionId, assignedHumanId);
      }
      await removeSessionParticipant(mappingId);
    })().catch((error) => {
      setIsRemoving(false);
      console.error("[participants] failed to remove participant", error);
    });
  }, [mappingId, assignedHumanId, sessionId]);

  return { remove, isRemoving };
}
