import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Button from "./Button";

interface NavigationStep {
  path: string;
  label: string;
  beforeNext?: () => Promise<unknown> | unknown;
}

// Room selection opens the workspace; its own header advances to confirmation.
const flowSteps: NavigationStep[] = [
  {
    path: "/",
    label: "홈",
    beforeNext: async () => (await import("../../config/roomSetupSession")).beginNewRoomSetup(),
  },
  {
    path: "/rooms",
    label: "샘플 선택",
    beforeNext: async () => (await import("../../config/roomSetupSession")).prepareSelectedRoomForManagement(),
  },
  {
    path: "/workspace",
    label: "배치 작업실",
  },
  { path: "/layout-confirm", label: "결과 확인" },
];

/** By name, because the module of the error is only loaded when a step needs it. */
function navigationErrorMessage(error: unknown, path: string): string {
  if (error instanceof Error && error.name === "RoomNotSelectedError") return "먼저 방을 선택해 주세요.";
  return path === "/rooms"
    ? "새 방을 만들지 못했습니다. 현재 선택을 유지한 채 다시 시도해 주세요."
    : "다음 단계로 이동하지 못했습니다. 다시 시도해 주세요.";
}

export default function Navbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const currentStepIndex = Math.max(flowSteps.findIndex((step) => step.path === location.pathname), 0);
  const isHome = currentStepIndex === 0;
  const isLastStep = currentStepIndex === flowSteps.length - 1;
  const previousStep = flowSteps[currentStepIndex - 1];
  const nextStep = flowSteps[currentStepIndex + 1];
  const [isNavigating, setIsNavigating] = useState(false);
  const [navigationError, setNavigationError] = useState("");
  const navigationInFlightRef = useRef(false);

  // Whatever the user does next, such as selecting a room, answers the message.
  useEffect(() => {
    if (!navigationError) return;
    const dismiss = () => setNavigationError("");
    document.addEventListener("click", dismiss);
    return () => document.removeEventListener("click", dismiss);
  }, [navigationError]);

  const goPrevious = () => {
    if (previousStep) {
      navigate(previousStep.path, { state: location.state });
    }
  };

  const goNext = async () => {
    if (navigationInFlightRef.current) return;
    navigationInFlightRef.current = true;
    const currentStep = flowSteps[currentStepIndex];
    setIsNavigating(true);
    setNavigationError("");

    try {
      const nextState = await currentStep.beforeNext?.();

      if (nextStep) {
        navigate(nextStep.path, { state: nextState ?? location.state });
      }
    } catch (error) {
      setNavigationError(navigationErrorMessage(error, location.pathname));
    } finally {
      setIsNavigating(false);
      navigationInFlightRef.current = false;
    }
  };

  return (
    <nav className="fixed inset-x-0 top-0 z-30 h-19 border-b border-[#e8e8e8] bg-[#fbfbfb]">
      <div className="flex h-full items-center justify-between px-10">
        <button
          type="button"
          onClick={() => navigate("/")}
          className="text-xl font-bold tracking-[0.02em] text-[#181818] transition-opacity hover:opacity-70 sm:text-2xl cursor-pointer"
        >
          ROOMFIT
        </button>

        <div className="flex items-center gap-3">
          {!isHome && previousStep && (
            <button
              type="button"
              onClick={goPrevious}
              className="hidden items-center justify-center rounded-full border border-[#111111] bg-white px-7 py-2.5 text-sm font-semibold text-[#111111] transition-colors hover:bg-[#f5f5f5] sm:inline-flex"
            >
              이전 단계
            </button>
          )}

          {/* LayoutConfirm.tsx has its own in-page "확정하기" button inside the
              요약 정보 aside, which also handles the thumbnail capture on
              confirm — keeping this navbar one too just doubled the button. */}
          {nextStep && !isLastStep && (
            <Button onClick={goNext} disabled={isNavigating} className="px-7 py-2.5">
              {isNavigating
                ? "저장 중..."
                : isHome ? "시작하기" : "다음 단계"}
            </Button>
          )}
        </div>
      </div>
      {navigationError && (
        <p role="alert" className="absolute left-5 right-5 top-[70px] sm:left-auto sm:right-10 rounded-lg bg-[#fff1f1] px-4 py-3 text-sm font-bold text-[#b42318] shadow">
          {navigationError}
        </p>
      )}
    </nav>
  );
}
