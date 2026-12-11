import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams, useNavigate, useLocation } from "react-router";
import createWebSocket from "../api/WebSocket";
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  Grid,
  IconButton,
  Step,
  StepButton,
  Stepper,
  Tooltip,
  Typography,
  ToggleButton,
  ToggleButtonGroup,
} from "@mui/material";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import { useSnackbar } from "notistack";
import mermaid from "mermaid";
import ReactMarkdown from "react-markdown";
import { FetchError } from "ofetch";
import { z } from "zod";

import Terminal from "../components/Terminal";
import GuacamoleClient from "../components/GuacamoleClient";
import WebFrame from "../components/WebFrame";
import TabControl from "../components/TabControl";
import TerminalTabs from "../components/TerminalTabs";
import FileEditor from "../components/FileEditor";
import BackendTimer from "../components/BackendTimer";

import { useOptionsStore } from "../stores/optionsStore";
import { APIRequest, httpStatusValidator, getHttpError } from "../api/Request";
import { useAuthStore } from "../stores/authStore.ts";

const environmentConfigurationValidator = z.object({
  files: z.array(z.string()),
  filePaths: z.array(z.string()),
  terminals: z.array(
    z.array(
      z.union([
        z.object({
          type: z.literal("Shell"),
          name: z.string(),
          executable: z.string(),
          cwd: z.string(),
          params: z.array(z.string()),
          provideTty: z.boolean(),
        }),
        z.object({
          type: z.literal("WebApp"),
          name: z.string(),
          url: z.string(),
        }),
        z.object({
          type: z.literal("Desktop"),
          name: z.string(), // TODO: backend sends far more elements but types in frontend do not match?
        }),
        z.object({
          type: z.literal("DockerShell"),
          name: z.string(),
          containerName: z.string(),
        }),
      ]),
    ),
  ),
  stepNames: z.array(z.string()),
  stepLabels: z.array(z.string()),
  rootPath: z.string().default(""), // TODO: setting defaults here as backend might send undefined
  workspaceFolders: z.array(z.string()).default([]),
  useCollaboration: z.boolean().default(false),
  useLanguageClient: z.boolean().default(false),
  isExam: z.boolean().default(false),
});

const environmentAssignmentValidator = z.object({
  content: z.string(),
});

export type TerminalStateType = {
  endpoint: string;
  state: string;
};

export interface Shell {
  type: "Shell";
  executable: string;
  cwd: string;
  params: string[];
  provideTty: boolean;
  name: string;
}

export interface WebApp {
  type: "WebApp";
  url: string;
  name: string;
}

export interface Desktop {
  type: "Desktop";
  name: string;
}

export interface DockerShell {
  type: "DockerShell";
  name: string;
  containerName: string;
}

export type TerminalType = Shell | Desktop | WebApp | DockerShell;

type EnvironmentState = {
  terminals: TerminalType[][];
  files: string[];
  filePaths: string[];
  stepNames: string[];
  stepLabels: string[];
  rootPath: string;
  workspaceFolders: string[];
  useCollaboration: boolean;
  useLanguageClient: boolean;
  isExam: boolean;
};

function Environment(): JSX.Element {
  const { environmentName } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdmin = useAuthStore((state) => state.isAdmin());
  const ownGroupNumber = useAuthStore((state) => state.groupNumber);
  const param = searchParams.get("groupNumber");
  const urlGroupNumber = param !== null ? Number(param) : undefined;
  const groupNumber = isAdmin
    ? urlGroupNumber ?? ownGroupNumber
    : ownGroupNumber;
  const { enqueueSnackbar, closeSnackbar } = useSnackbar();
  const { darkMode } = useOptionsStore();
  const [prevDarkMode, setPrevDarkMode] = useState<boolean>(darkMode);
  const [graphs, setGraphs] = useState<string[]>([]);
  const [assignment, setAssignment] = useState<string>(""); // TODO Das ist der Content des LabSheet
  const [instanceStatus, setInstanceStatus] = useState<string>("");
  const [environmentStatus, setEnvironmentStatus] = useState<string>("running");
  const [state, setState] = useState<EnvironmentState>({
    terminals: [],
    files: [],
    filePaths: [],
    stepNames: [],
    stepLabels: [],
    rootPath: "",
    workspaceFolders: [],
    useCollaboration: false,
    useLanguageClient: false,
    isExam: false,
  });
  const [terminalState, setTerminalState] = useState<TerminalStateType[]>([]);
  const [activeStep, setActiveStep] = useState<number>(0);
  const [showRestartDialog, setShowRestartDialog] = useState(false);
  const [showSubmitDialog, setShowSubmitDialog] = useState(false);

  // Layout mode state with localStorage persistence
  const [layoutMode, setLayoutMode] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("sdn_hub_layout_mode");
      if (saved === "sheet-over-terminals" || saved === "terminals-right" || saved === "legacy-tabs") {
        return saved;
      }
    } catch {
      // ignore
    }
    return "sheet-over-terminals";
  });

  const handleLayoutChange = (_event: React.MouseEvent<HTMLElement>, newMode: string | null) => {
    if (newMode !== null) {
      setLayoutMode(newMode);
      try {
        localStorage.setItem("sdn_hub_layout_mode", newMode);
      } catch {
        // ignore
      }
    }
  };

  useEffect(() => {
    if (!isAdmin && urlGroupNumber !== undefined) {
      void navigate(location.pathname, { replace: true });
    }
  }, [isAdmin, urlGroupNumber, navigate, location.pathname]);

  const loadEnvironmentConfig = useCallback(() => {
    APIRequest(
      `/environment/${environmentName}/configuration`,
      environmentConfigurationValidator,
    )
      .then((payload) => {
        if (payload.success) {
          setState(payload.data);
        } else throw payload.error;
      })
      .catch((reason: unknown) => {
        console.log("DEBUG: loadEnvironmentConfig failed");
        console.log(reason);
      });
  }, [environmentName]);

  const loadAssignment = useCallback(() => {
    APIRequest(
      `/environment/${environmentName}/assignment`,
      environmentAssignmentValidator,
    )
      .then((payload) => {
        if (payload.success) {
          setAssignment(payload.data.content);
        } else throw payload.error;
      })
      .catch((reason: unknown) => {
        console.log("DEBUG: loadAssignment failed");
        console.log(reason);
      });
  }, [environmentName]);

  const loadProviderInstanceStatus = useCallback(() => {
    const query: Record<string, unknown> = {};
    if (groupNumber !== undefined) {
      query.groupNumber = groupNumber;
    }
    APIRequest(
      `/environment/${environmentName}/provider-instance-status`,
      httpStatusValidator, {
        query
      }
    )
      .then((payload) => {
        if (payload.success) {
          setInstanceStatus(payload.data.message);
        }
      })
      .catch((reason: unknown) => {
        console.log("DEBUG: loadProviderInstanceStatus failed");
        console.log(reason);
      });
  }, [environmentName, groupNumber]);

  function handleRestartDialogOpen() {
    setShowRestartDialog(true);
  }

  function handleRestartDialogClose() {
    setShowRestartDialog(false);
  }

  function handleRestartDialogConfirm() {
    void restartEnvironment();
    setShowRestartDialog(false);
  }

  function handleSubmitDialogOpen() {
    setShowSubmitDialog(true);
  }

  function handleSubmitDialogClose() {
    setShowSubmitDialog(false);
  }

  function handleSubmitDialogConfirm() {
    void submitAssignment();
    setShowSubmitDialog(false);
  }

  function handleDialogTestOpen(message: string): Promise<string | null> {
    return new Promise((resolve) => {
      setTimeout(() => {
        const answer = window.prompt(message);
        resolve(answer);
      }, 100);
    });
  }

  async function checkStepTest(stepIndex?: number) {
    const currentStep = stepIndex !== undefined ? stepIndex : activeStep;
    const testSnack = enqueueSnackbar("Testing step result...", {
      variant: "info",
      persist: true,
    });

    try {
      const payload = await APIRequest(
        `/environment/${environmentName}/test`,
        httpStatusValidator,
        {
          method: "POST",
          body: {
            activeStep: currentStep,
            terminalState: terminalState,
          },
        },
      );

      if (payload.success) {
        if (payload.data.status === "dialog") {
          closeSnackbar(testSnack);
          const userAnswer = await handleDialogTestOpen(payload.data.message);
          if (userAnswer === null) {
            enqueueSnackbar("Test cancelled", { variant: "info" });
            return;
          }

          const validationSnack = enqueueSnackbar("Validating answer...", {
            variant: "info",
            persist: true,
          });

          try {
            const validationPayload = await APIRequest(
              `/environment/${environmentName}/test`,
              httpStatusValidator,
              {
                method: "POST",
                body: {
                  activeStep: currentStep,
                  terminalState: terminalState,
                  dialogAnswer: userAnswer,
                },
              },
            );

            closeSnackbar(validationSnack);

            if (validationPayload.success) {
              if (validationPayload.data.status === "passed") {
                enqueueSnackbar("Test passed!", { variant: "success" });
                if (currentStep < state.stepLabels.length) {
                  setActiveStep(currentStep + 1);
                }
              } else {
                enqueueSnackbar(validationPayload.data.message, {
                  variant: "error",
                });
              }
            } else throw validationPayload.error;
          } catch (error) {
            closeSnackbar(validationSnack);
            let errorMessage = "Unknown error";
            if (error instanceof FetchError) {
              const httpError = await getHttpError(error);
              if (httpError.success) errorMessage = httpError.data.message;
              else errorMessage = httpError.error.message;
            } else if (error instanceof Error) {
              errorMessage = error.message;
            }
            enqueueSnackbar(`Validation failed! (${errorMessage})`, {
              variant: "error",
            });
          }
        } else if (payload.data.status === "passed") {
          enqueueSnackbar("Test passed!", { variant: "success" });
          if (currentStep < state.stepLabels.length) {
            setActiveStep(currentStep + 1);
          }
        } else {
          enqueueSnackbar(payload.data.message, { variant: "error" });
        }
      } else throw payload.error;
    } catch (error) {
      let errorMessage = "Unknown error";
      if (error instanceof FetchError) {
        const httpError = await getHttpError(error);
        if (httpError.success) errorMessage = httpError.data.message;
        else errorMessage = httpError.error.message;
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }
      enqueueSnackbar(`Test failed! (${errorMessage})`, { variant: "error" });
    }

    closeSnackbar(testSnack);
  }

  async function restartEnvironment() {
    const query: Record<string, unknown> = {};
    if (groupNumber !== undefined) {
      query.groupNumber = groupNumber;
    }
    const restartSnack = enqueueSnackbar("Restarting environment...", {
      variant: "info",
      persist: true,
    });
    setEnvironmentStatus("restarting");

    try {
      await APIRequest(
        `/environment/${environmentName}/restart`,
        httpStatusValidator,
        {
          method: "POST",
          query,
        },
      );

      enqueueSnackbar("Restart successful!", { variant: "success" });
      setEnvironmentStatus("running");
    } catch (error) {
      let errorMessage = "Unknown error";
      if (error instanceof FetchError) {
        const httpError = await getHttpError(error);
        if (httpError.success) errorMessage = httpError.data.message;
        else errorMessage = httpError.error.message;
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }
      enqueueSnackbar(`Restart failed! (${errorMessage})`, {
        variant: "error",
      });
      setEnvironmentStatus("error");
    }

    closeSnackbar(restartSnack);
  }

  async function submitAssignment() {
    const submitSnack = enqueueSnackbar("Submitting result...", {
      variant: "info",
      persist: true,
    });

    try {
      const payload = await APIRequest(
        `/environment/${environmentName}/submit`,
        httpStatusValidator,
        {
          method: "POST",
          body: {
            activeStep: activeStep,
            terminalState: terminalState,
          },
        },
      );

      if (payload.success) {
        enqueueSnackbar("Submission successful! " + payload.data.message, {
          variant: "success",
        });
      } else throw payload.error;
    } catch (error) {
      let errorMessage = "Unknown error";
      if (error instanceof FetchError) {
        const httpError = await getHttpError(error);
        if (httpError.success) errorMessage = httpError.data.message;
        else errorMessage = httpError.error.message;
      } else if (error instanceof Error) {
        errorMessage = error.message;
      }
      enqueueSnackbar(`Submission failed! (${errorMessage})`, {
        variant: "error",
      });
    }

    closeSnackbar(submitSnack);
  }

  function storeTerminalState(endpoint: string, current: string) {
    const newTerminalState: TerminalStateType = {
      endpoint: endpoint,
      state: current,
    };
    const endpointIndex = terminalState.findIndex(
      (element) => element.endpoint === endpoint,
    );

    const states = [...terminalState];
    if (endpointIndex === -1) {
      states.push(newTerminalState);
    } else {
      states[endpointIndex] = newTerminalState;
    }

    setTerminalState(states);
  }

  function getTerminalState(endpoint: string) {
    return terminalState.find((element) => element.endpoint === endpoint)
      ?.state;
  }

  useEffect(() => {
    // TODO: offload into router loader
    loadEnvironmentConfig();
    loadAssignment();
    loadProviderInstanceStatus();
  }, [loadEnvironmentConfig, loadAssignment, loadProviderInstanceStatus]);

  useEffect(() => {
    const websocket = createWebSocket(`/environment/${environmentName}/labsheet`);
    const unmounted = false;
    websocket.onopen = () => {
      websocket.send(
        `auth ${useAuthStore.getState().token}`,
      );
      if (unmounted) {
        websocket.close();
        return;
      }

      websocket.onmessage = (event: MessageEvent) => {
        try {
          if (typeof event.data !== "string") {
            console.warn("WS message is not a string", event.data);
            return;
          }

          const parsed = JSON.parse(event.data) as unknown;

          if (
            typeof parsed === "object" &&
            parsed !== null &&
            "type" in parsed &&
            (parsed.type === "sheet-update" ? "content" in parsed : true)
          ) {
            const msg = parsed as { type: string; content?: string };

            if (msg.type === "sheet-update" && typeof msg.content === "string") {
              setAssignment(msg.content);
              enqueueSnackbar("Lab Sheet updated by admin!", { variant: "info" });
            }
          }
        } catch (error) {
          console.error("Error parsing WS message:", error);
        }
      };

      websocket.onerror = (event) => {
        console.error("[WS error]", event);
      };
    };
    return () => websocket.close();
  }, [enqueueSnackbar, environmentName, groupNumber]);

  useEffect(() => {
    mermaid.initialize({
      theme: darkMode ? "dark" : "default",
    });
  }, [darkMode]);

  useEffect(() => {
    const elements = document.querySelectorAll("code.language-mermaid");
    const newGraphs: string[] = [];

    for (const element of elements) {
      newGraphs.push(element.innerHTML);
    }

    setGraphs(newGraphs);
  }, [assignment]);

  useEffect(() => {
    if (darkMode !== prevDarkMode) {
      const elements = document.querySelectorAll<HTMLElement>(
        "code.language-mermaid",
      );

      for (let i = 0; i < elements.length; i++) {
        const currentElement = elements[i];
        const isTagged = currentElement.hasAttribute("data-processed");

        if (isTagged) {
          currentElement.removeAttribute("data-processed");
          currentElement.innerHTML = graphs[i];
        }
      }

      setPrevDarkMode(darkMode);
    }
  }, [darkMode, prevDarkMode, graphs]);

  useEffect(() => {
    mermaid
      .run({
        nodes: document.querySelectorAll<HTMLElement>("code.language-mermaid"),
      })
      .catch((reason: unknown) => {
        console.log("DEBUG: Failed to render mermaid graphs\n", reason);
      });
  });

  // Render components
  const assignmentPanel = (
    <Grid
      container
      direction="row"
      spacing={1}
      sx={{
        justifyContent: "flex-start",
        alignItems: "center",
        height: "100%",
        overflowY: "auto",
        p: 1,
      }}>
      <Grid item xs={12}>
        <ReactMarkdown className="myMarkdownContainer">
          {assignment}
        </ReactMarkdown>
      </Grid>
      <Grid item xs={12}>
        <Grid
          container
          direction="row"
          spacing={1}
          sx={{
            justifyContent: "flex-start",
            alignItems: "center"
          }}>
          {state.stepLabels.length > 0 && (
            <Grid item>
              <Stepper nonLinear activeStep={activeStep}>
                {Array.isArray(state.stepLabels) &&
                  state.stepLabels.length > 0 &&
                  state.stepLabels.map((stepLabel, index) => (
                    <Step key={index}>
                      <StepButton
                        key={index}
                        onClick={() => {
                          setActiveStep(index);
                          void checkStepTest(index);
                        }}
                      >
                        {stepLabel}
                      </StepButton>
                    </Step>
                  ))}
              </Stepper>
            </Grid>
          )}
          <Grid item>
            <Typography variant="body2">{instanceStatus}</Typography>
            <Button
              variant="contained"
              color="primary"
              onClick={handleSubmitDialogOpen}
            >
              Finish & Submit
            </Button>
          </Grid>
        </Grid>
      </Grid>
    </Grid>
  );

  const terminalsPanel = (() => {
    if (environmentStatus === "running" && environmentName) {
      const terminalTabNames = new Array<string>();
      const terminals = state.terminals.map(
        (subterminals: TerminalType[]) =>
          subterminals.map((subterminal, index) => {
            terminalTabNames.push(subterminal.name);

            if (subterminal.type === "Shell" || subterminal.type === "DockerShell") {
              return (
                <Terminal
                  key={subterminal.name}
                  wsEndpoint={`/environment/${environmentName}/type/${subterminal.name}`}
                  terminalState={getTerminalState(
                    `/environment/${environmentName}/type/${subterminal.name}`,
                  )}
                  onTerminalUnmount={storeTerminalState}
                  role={isAdmin ? "admin" : undefined}
                  groupNumber={groupNumber}
                />
              );
            }

            if (subterminal.type === "Desktop") {
              return (
                <GuacamoleClient
                  key={subterminal.name}
                  alias={subterminal.name}
                  environment={environmentName}
                  wsEndpoint={`/environment/${environmentName}/desktop/${subterminal.name}`}
                />
              );
            }

            if (subterminal.type === "WebApp") {
              return (
                <WebFrame
                  key={subterminal.name}
                  url={subterminal.url}
                />
              );
            } else {
              return (
                <Typography key={index}>
                  unknown terminal type
                </Typography>
              );
            }
          }),
      );

      return (
        <TerminalTabs tabNames={terminalTabNames}>
          {terminals.flat()}
        </TerminalTabs>
      );
    } else return null;
  })();

  const editorPanel = state.files.length > 0 && environmentName ? (
    <FileEditor
      files={state.files}
      filePaths={state.filePaths}
      environment={environmentName}
      rootPath={state.rootPath}
      workspaceFolders={state.workspaceFolders}
      useCollaboration={state.useCollaboration}
      useLanguageClient={state.useLanguageClient}
      groupNumber={groupNumber}
    />
  ) : (
    <Typography>Fetching files to initialize editor...</Typography>
  );

  const layoutSelector = (
    <Box sx={{ display: "flex", alignItems: "center", gap: 1, px: 1 }}>
      <Typography variant="body2">Layout:</Typography>
      <ToggleButtonGroup
        value={layoutMode}
        exclusive
        onChange={handleLayoutChange}
        size="small"
        aria-label="layout mode"
      >
        <ToggleButton value="sheet-over-terminals" title="Sheet over Terminals (Left) & Editor (Right)">
          Lab Sheet / Terminals
        </ToggleButton>
        <ToggleButton value="terminals-right" title="Assignment (Left) & Terminals over Editor (Right)">
          Terminals Right
        </ToggleButton>
        <ToggleButton value="legacy-tabs" title="Legacy Tabbed View">
          Tabbed
        </ToggleButton>
      </ToggleButtonGroup>
    </Box>
  );

  return (
    <>
      <Box sx={{ p: 1, display: "flex", justifyContent: "flex-end", alignItems: "center", bgcolor: "background.default" }}>
        {layoutSelector}
        <Box sx={{ flexGrow: 1 }} />
        {state.isExam && (
          <BackendTimer environmentName={environmentName ?? ""} groupNumber={groupNumber} />
        )}
        <Typography variant="body2" sx={{ mx: 2 }}>
          Status: {environmentStatus}
        </Typography>
        <Tooltip title="Restart environment" placement="left">
          <IconButton color="primary" onClick={handleRestartDialogOpen} aria-label="Restart environment">
            <RestartAltIcon />
          </IconButton>
        </Tooltip>
      </Box>

      {layoutMode === "legacy-tabs" && (
        <Grid container spacing={0}>
          <Grid item xs={6}>
            <TabControl
              tabNames={["Assignment", "Terminals"]}
            >
              {assignmentPanel}
              <Box sx={{ p: 1 }}>{terminalsPanel}</Box>
            </TabControl>
          </Grid>
          <Grid item xs={6}>
            {editorPanel}
          </Grid>
        </Grid>
      )}

      {layoutMode === "sheet-over-terminals" && (
        <Grid container spacing={1} sx={{ p: 1, height: "calc(100vh - 120px)" }}>
          <Grid item xs={6} sx={{ display: "flex", flexDirection: "column", height: "100%", gap: 1 }}>
            <Box sx={{ flex: 1, border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "auto", p: 1 }}>
              <Typography variant="subtitle2" color="textSecondary">Lab Sheet</Typography>
              {assignmentPanel}
            </Box>
            <Box sx={{ flex: 1, border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "auto", p: 1 }}>
              <Typography variant="subtitle2" color="textSecondary">Terminals</Typography>
              {terminalsPanel}
            </Box>
          </Grid>
          <Grid item xs={6} sx={{ height: "100%" }}>
            <Box sx={{ height: "100%", border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "hidden" }}>
              {editorPanel}
            </Box>
          </Grid>
        </Grid>
      )}

      {layoutMode === "terminals-right" && (
        <Grid container spacing={1} sx={{ p: 1, height: "calc(100vh - 120px)" }}>
          <Grid item xs={6} sx={{ height: "100%" }}>
            <Box sx={{ height: "100%", border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "auto", p: 1 }}>
              <Typography variant="subtitle2" color="textSecondary">Lab Sheet</Typography>
              {assignmentPanel}
            </Box>
          </Grid>
          <Grid item xs={6} sx={{ display: "flex", flexDirection: "column", height: "100%", gap: 1 }}>
            <Box sx={{ flex: 1, border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "auto", p: 1 }}>
              <Typography variant="subtitle2" color="textSecondary">Terminals</Typography>
              {terminalsPanel}
            </Box>
            <Box sx={{ flex: 1, border: "1px solid", borderColor: "divider", borderRadius: 1, overflow: "hidden" }}>
              {editorPanel}
            </Box>
          </Grid>
        </Grid>
      )}

      <Dialog
        open={showRestartDialog}
        onClose={handleRestartDialogClose}
        aria-describedby="alert-dialog-restart-confirmation-description"
      >
        <DialogContent>
          <DialogContentText id="alert-dialog-restart-confirmation-description">
            Restart environment? All processes in terminals will be killed.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleRestartDialogClose} color="primary" autoFocus>
            No
          </Button>
          <Button onClick={handleRestartDialogConfirm} color="primary">
            Yes
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={showSubmitDialog}
        onClose={handleSubmitDialogClose}
        aria-describedby="alert-dialog-submit-confirmation-description"
      >
        <DialogContent>
          <DialogContentText id="alert-dialog-submit-confirmation-description">
            Finish and submit assignment result?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleSubmitDialogClose} color="primary" autoFocus>
            No
          </Button>
          <Button onClick={handleSubmitDialogConfirm} color="primary">
            Yes
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

export const Component = Environment;
export default Environment;
