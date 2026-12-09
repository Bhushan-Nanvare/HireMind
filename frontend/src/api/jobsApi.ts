import api from "./axiosClient";

export type JobStatus = "OPEN" | "CLOSED";

/** A job as candidates see it */
export interface PublicJob {
  id: string;
  title: string;
  description: string;
  status: JobStatus;
  createdAt: string;
  recruiter: { companyName: string };
}

/** A recruiter's own job posting */
export interface OwnJob {
  id: string;
  title: string;
  description: string;
  status: JobStatus;
  voiceOnly: boolean;
  createdAt: string;
  applicantCount: number;
}

export interface JobInput {
  title: string;
  description: string;
  voiceOnly: boolean;
}

/** Open jobs only */
export async function listJobs(): Promise<PublicJob[]> {
  const res = await api.get("/jobs");
  return res.data.data;
}

export async function getJob(jobId: string): Promise<PublicJob> {
  const res = await api.get(`/jobs/${jobId}`);
  return res.data.data;
}

export async function listMyJobs(): Promise<OwnJob[]> {
  const res = await api.get("/jobs/mine");
  return res.data.data;
}

export async function createJob(input: JobInput): Promise<OwnJob> {
  const res = await api.post("/jobs", input);
  return res.data.data;
}

export async function updateJob(jobId: string, input: JobInput): Promise<OwnJob> {
  const res = await api.patch(`/jobs/${jobId}`, input);
  return res.data.data;
}

export async function setJobStatus(jobId: string, status: JobStatus): Promise<OwnJob> {
  const res = await api.patch(`/jobs/${jobId}/status`, { status });
  return res.data.data;
}

/** Only allowed while the job has no applicants */
export async function deleteJob(jobId: string): Promise<void> {
  await api.delete(`/jobs/${jobId}`);
}

export interface PoolCandidate {
  candidateId: string;
  fullName: string;
  matchScore: number;
  /** The resume section that matched, or null for resumes uploaded before chunking. */
  evidence: string | null;
  /** Set when this candidate already applied to the job, so the recruiter can open their application. */
  applicationId: string | null;
}

export async function searchCandidatePool(jobId: string): Promise<PoolCandidate[]> {
  const res = await api.get(`/jobs/${jobId}/candidates`);
  return res.data.data;
}
