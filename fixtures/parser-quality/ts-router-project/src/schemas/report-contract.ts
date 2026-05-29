export type ReportCreateRequest = {
  workspaceId: string;
};

export type ReportCreateResponse = {
  reportId: string;
};

export interface ReportStatusResponse {
  status: "ready" | "pending";
}
