import {
  isOpenRepair,
  type RepairStatus,
  type RepairPriority,
  type RepairOutcome,
} from "./repairTypes";

import {
  type RepairTicket,
  type RepairAsset,
  type RepairPreviewUser,
  type RepairPreviewRole,
} from "./demoData";

import {
  repairPreviewEnabled,
  getRepairPreview,
  getServerRepairPreview,
  subscribeRepairPreview,
  setRepairPreviewUser,
  resetRepairPreview,
  type RepairPreviewState,
} from "./previewStore";

import {
  canReadRepair,
  canCreateRepair,
  createRepair,
  executeRepairAction,
  getAllowedRepairActions,
  getRepairBlockReasons,
  getVietnamCalendarDate,
  type CreateRepairInput,
  type RepairActionInput,
} from "./repairActions";

export type RepairFilters = {
  q: string;
  status: "" | RepairStatus;
  priority: "" | RepairPriority;
  assetId: string;
  assigneeId: string;
  assignment: "" | "MINE" | "UNASSIGNED";
  outcome: "" | RepairOutcome;
  detectedFrom: string;
  detectedTo: string;
  reviewDateFrom: string;
  reviewDateTo: string;
  needsCoordination: boolean;
};

export const initialRepairFilters: RepairFilters = {
  q: "",
  status: "",
  priority: "",
  assetId: "",
  assigneeId: "",
  assignment: "",
  outcome: "",
  detectedFrom: "",
  detectedTo: "",
  reviewDateFrom: "",
  reviewDateTo: "",
  needsCoordination: false,
};

export type RepairSummary = {
  total: number;
  open: number;
  waiting: number;
  inProgress: number;
  paused: number;
  closed: number;
  cancelled: number;
  repaired: number;
  noFaultFound: number;
  unresolved: number;
};

export type RepairListItem = {
  ticket: RepairTicket;
  asset: RepairAsset | null;
  assigneeName: string | null;
};

export type RepairListResponse = {
  data: RepairListItem[];
  summary: RepairSummary;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
};

export type RepairContext = {
  preview: boolean;
  ready: boolean;
  actorId: string;
  role: RepairPreviewRole;
  canCreate: boolean;
  users: RepairPreviewUser[];
  technicians: RepairPreviewUser[];
  assets: RepairAsset[];
};

const priorityOrder: Record<
  RepairPriority,
  number
> = {
  URGENT: 0,
  HIGH: 1,
  NORMAL: 2,
};

const contextCache = new WeakMap<
  RepairPreviewState,
  RepairContext
>();

function createContext(
  state: RepairPreviewState
): RepairContext {
  const cached = contextCache.get(state);

  if (cached) return cached;

  const actor = state.users.find(
    (user) =>
      user.id === state.session.userId &&
      user.active &&
      user.role === state.session.role
  );

  const visibleAssets =
    actor?.role === "NPT"
      ? state.assets.filter(
          (asset) =>
            asset.custodianId === actor.id
        )
      : actor
        ? state.assets
        : [];

  const context: RepairContext = {
    preview: repairPreviewEnabled,
    ready: Boolean(actor),
    actorId: actor?.id ?? "",
    role: state.session.role,
    canCreate: canCreateRepair(state),
    users: state.users.filter(
      (user) => user.active
    ),
    technicians: state.users.filter(
      (user) =>
        user.role === "NVKT" &&
        user.active
    ),
    assets: visibleAssets,
  };

  contextCache.set(state, context);

  return context;
}

export function getRepairContext(): RepairContext {
  return createContext(
    getRepairPreview()
  );
}

export function getServerRepairContext(): RepairContext {
  return createContext(
    getServerRepairPreview()
  );
}

export function subscribeRepairService(
  listener: () => void
) {
  return subscribeRepairPreview(listener);
}

export function validateRepairFilters(
  filters: RepairFilters
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (
    filters.detectedFrom &&
    filters.detectedTo &&
    filters.detectedFrom > filters.detectedTo
  ) {
    errors.detectedTo =
      "Ngày đến không được trước ngày bắt đầu.";
  }

  if (
    filters.reviewDateFrom &&
    filters.reviewDateTo &&
    filters.reviewDateFrom > filters.reviewDateTo
  ) {
    errors.reviewDateTo =
      "Ngày đến không được trước ngày bắt đầu.";
  }

  if (
    filters.assignment &&
    filters.assigneeId
  ) {
    errors.assigneeId =
      "Không chọn đồng thời người thực hiện và bộ lọc phân công.";
  }

  return errors;
}

function matchesDateRange(
  value: string | null,
  from: string,
  to: string
): boolean {
  if (!from && !to) return true;

  if (!value) return false;

  const date = /^\d{4}-\d{2}-\d{2}$/.test(
    value
  )
    ? value
    : getVietnamCalendarDate(value);

  if (!date) return false;
  if (from && date < from) return false;
  if (to && date > to) return false;

  return true;
}

function normalizeSearch(
  value: string
): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function compareRepairs(
  first: RepairTicket,
  second: RepairTicket
): number {
  const firstOpen =
    isOpenRepair(first.status);

  const secondOpen =
    isOpenRepair(second.status);

  if (firstOpen !== secondOpen) {
    return firstOpen ? -1 : 1;
  }

  if (firstOpen) {
    const priorityDifference =
      priorityOrder[first.priority] -
      priorityOrder[second.priority];

    if (priorityDifference !== 0) {
      return priorityDifference;
    }

    return (
      Date.parse(first.detectedAt) -
        Date.parse(second.detectedAt) ||
      first.id.localeCompare(second.id)
    );
  }

  return (
    Date.parse(second.detectedAt) -
      Date.parse(first.detectedAt) ||
    second.id.localeCompare(first.id)
  );
}

function summarizeRepairs(
  tickets: RepairTicket[]
): RepairSummary {
  return {
    total: tickets.length,

    open: tickets.filter(
      (item) => isOpenRepair(item.status)
    ).length,

    waiting: tickets.filter(
      (item) => item.status === "WAITING"
    ).length,

    inProgress: tickets.filter(
      (item) => item.status === "IN_PROGRESS"
    ).length,

    paused: tickets.filter(
      (item) => item.status === "PAUSED"
    ).length,

    closed: tickets.filter(
      (item) => item.status === "CLOSED"
    ).length,

    cancelled: tickets.filter(
      (item) => item.status === "CANCELLED"
    ).length,

    repaired: tickets.filter(
      (item) =>
        item.status === "CLOSED" &&
        item.result?.effectiveOutcome ===
          "REPAIRED"
    ).length,

    noFaultFound: tickets.filter(
      (item) =>
        item.status === "CLOSED" &&
        item.result?.effectiveOutcome ===
          "NO_FAULT_FOUND"
    ).length,

    unresolved: tickets.filter(
      (item) =>
        item.status === "CLOSED" &&
        item.result?.effectiveOutcome ===
          "UNRESOLVED"
    ).length,
  };
}

function requirePreviewMode() {
  if (!repairPreviewEnabled) {
    throw new Error(
      "Chức năng sửa chữa chưa kết nối API."
    );
  }
}

// Adapter kiểm thử FE, thay bằng API chính thức khi tích hợp.
export const repairService = {
  async list(
    filters: RepairFilters,
    page = 1,
    limit = 20
  ): Promise<RepairListResponse> {
    requirePreviewMode();

    const errors =
      validateRepairFilters(filters);

    if (Object.keys(errors).length) {
      throw new Error(
        Object.values(errors)[0]
      );
    }

    const state = getRepairPreview();

    const query = normalizeSearch(
      filters.q
    );

    const visible = state.tickets
      .filter(
        (ticket) =>
          canReadRepair(state, ticket)
      )
      .filter((ticket) => {
        const asset = state.assets.find(
          (item) =>
            item.id === ticket.assetId
        );

        const search = normalizeSearch(
          [
            ticket.repairCode,
            asset?.code ?? "",
            asset?.name ?? "",
          ].join(" ")
        );

        const needsCoordination =
          ticket.needsCoordination ||
          (
            isOpenRepair(ticket.status) &&
            !!ticket.assigneeId &&
            !state.users.some(
              (user) =>
                user.id === ticket.assigneeId &&
                user.active &&
                user.role === "NVKT"
            )
          );

        return (
          (!query ||
            search.includes(query)) &&

          (!filters.status ||
            ticket.status ===
              filters.status) &&

          (!filters.priority ||
            ticket.priority ===
              filters.priority) &&

          (!filters.assetId ||
            ticket.assetId ===
              filters.assetId) &&

          (!filters.assigneeId ||
            ticket.assigneeId ===
              filters.assigneeId) &&

          (filters.assignment !== "MINE" ||
            ticket.assigneeId ===
              state.session.userId) &&

          (filters.assignment !==
            "UNASSIGNED" ||
            !ticket.assigneeId) &&

          (!filters.outcome ||
            ticket.result?.effectiveOutcome ===
              filters.outcome) &&

          (!filters.needsCoordination ||
            needsCoordination) &&

          matchesDateRange(
            ticket.detectedAt,
            filters.detectedFrom,
            filters.detectedTo
          ) &&

          matchesDateRange(
            ticket.reviewDate,
            filters.reviewDateFrom,
            filters.reviewDateTo
          )
        );
      })
      .sort(compareRepairs);

    const safeLimit = Math.min(
      100,
      Math.max(1, Math.floor(limit) || 20)
    );

    const totalPages = Math.ceil(
      visible.length / safeLimit
    );

    const safePage = Math.max(
      1,
      Math.min(
        Math.floor(page) || 1,
        Math.max(1, totalPages)
      )
    );

    const start =
      (safePage - 1) * safeLimit;

    return {
      data: visible
        .slice(
          start,
          start + safeLimit
        )
        .map((ticket) => ({
          ticket,
          asset:
            state.assets.find(
              (asset) =>
                asset.id === ticket.assetId
            ) ?? null,
          assigneeName:
            state.users.find(
              (user) =>
                user.id === ticket.assigneeId
            )?.name ?? null,
        })),

      summary: summarizeRepairs(
        visible
      ),

      pagination: {
        page: safePage,
        limit: safeLimit,
        total: visible.length,
        totalPages,
      },
    };
  },

  async detail(id: string) {
    requirePreviewMode();

    const state = getRepairPreview();

    const ticket = state.tickets.find(
      (item) => item.id === id
    );

    if (
      !ticket ||
      !canReadRepair(state, ticket)
    ) {
      throw new Error(
        "Không tìm thấy phiếu sửa chữa."
      );
    }

    return {
      ticket,
      asset:
        state.assets.find(
          (item) =>
            item.id === ticket.assetId
        ) ?? null,
      allowedActions:
        getAllowedRepairActions(
          state,
          ticket
        ),
      blockReasons:
        getRepairBlockReasons(
          state,
          ticket
        ),
    };
  },

  async create(
    input: CreateRepairInput
  ): Promise<RepairTicket> {
    requirePreviewMode();

    return createRepair(input);
  },

  async execute(
    id: string,
    expectedVersion: string,
    input: RepairActionInput
  ): Promise<RepairTicket> {
    requirePreviewMode();

    return executeRepairAction(
      id,
      expectedVersion,
      input
    );
  },

  choosePreviewUser(
    userId: string
  ) {
    requirePreviewMode();

    setRepairPreviewUser(userId);
  },

  resetPreview() {
    requirePreviewMode();

    return resetRepairPreview();
  },
};