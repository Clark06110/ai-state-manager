export interface StepOutput {
  stdout: string;
  stderr: string;
  exitCode: number;
  completedAt: string;
}

export interface WorkflowContext {
  runId: string;
  workflowName: string;
  stepOutputs: Record<string, StepOutput>;
  currentInput: string;
  error: string | null;
}
