import { useQuery } from "@tanstack/react-query"
import { APIRequest } from "./api/Request"
import { z } from "zod"

// the assignment types this frontend shows; a backend with a newer type must
// not break the whole list, so types are parsed as strings and unknown ones
// are dropped with one console warning per type (#163)
const knownAssignmentTypes = ["normal", "k8s", "k8s-vcluster", "game"] as const
const warnedAssignmentTypes = new Set<string>()

function isKnownAssignment(assignment: { name: string; type: string }): assignment is Assignment {
  if ((knownAssignmentTypes as readonly string[]).includes(assignment.type)) return true
  if (!warnedAssignmentTypes.has(assignment.type)) {
    warnedAssignmentTypes.add(assignment.type)
    console.warn(`Ignoring assignments of unknown type "${assignment.type}"`)
  }
  return false
}

const assignmentsValidator = z
  .array(
    z.object({
      name: z.string(),
      type: z.string()
    })
  )
  .transform((assignments) => assignments.filter(isKnownAssignment))
const pointsValidator = z.record(z.string(), z.number())
const deployedEnvironmentValidator = z.array(
  z.object({
    assignmentName: z.string(),
    instance: z.string(),
    isReady: z.boolean(),
    isReadyInUserSession: z.boolean(),
    isReadyInGroup: z.boolean(),
  })
)
const submissionsValidator = z.array(
  z.object({
    assignmentName: z.string().min(1),
    lastChanged: z.string().transform((v) => new Date(v)),
    points: z.number().optional(),
  })
)

export type AssignmentType = (typeof knownAssignmentTypes)[number]
export interface Assignment {
  name: string
  type: AssignmentType
}

export interface AssignmentContextData {
  deployedUser: string[]
  deployedGroup: string[]
  preparing: boolean
  progressAssignment: string
  submissions: { assignmentName: string; lastChanged: Date; points?: number }[]
  pointLimits: Record<string, number | undefined>
}

export function useAssignmentsData(): {
  assignments: Assignment[];
  points: Record<string, number>;
} {
  const assignmentsQuery = useQuery({
    queryKey: ["assignments"],
    queryFn: async () => {
      const res = await APIRequest("/user/assignments", assignmentsValidator)
      if(!res.success) {
        throw res.error
      }
      return res.data
    }
  })
  const pointsQuery = useQuery({
    queryKey: ["ponitLinits"],
    queryFn: async () => {
      const res = await APIRequest("/user/point-limits", pointsValidator)
      return res.success ? res.data : {}
    }
  })

  return { assignments: assignmentsQuery.data || [], points: pointsQuery.data || {} }
}

export function useEnvironmentStatus(): {
  deployedUser: string[];
  deployedGroup: string[];
  preparing: boolean;
  submissions: AssignmentContextData["submissions"];
  isLoading: boolean;
  refetchAll: () => void;
} {
  const refetchInterval = 2000

  const deployedEnvironmentsQuery = useQuery({
    queryKey: ["deployedEnvironments"],
    queryFn: async () => {
      const res = await APIRequest("/environment/deployed-environments", deployedEnvironmentValidator)
      return res.success ? res.data : []
    },
    refetchInterval
  })
  const submissionsQuery = useQuery({
    queryKey: ["submissions"],
    queryFn: async () => {
      const res = await APIRequest("/environment/submissions", submissionsValidator)
      return res.success ? res.data : []
    },
    refetchInterval
  })

  const deployedEnvironments = deployedEnvironmentsQuery.data || []
  const deployedUser = [...new Set(
    deployedEnvironments.filter((env) => env.isReadyInUserSession).map((env) => env.assignmentName)
  )]
  const deployedGroup = [...new Set(
    deployedEnvironments.filter((env) => env.isReadyInGroup).map((env) => env.assignmentName)
  )]
  // an environment for this user or their group is still being prepared (deployed but not yet
  // ready) - block further deploy/undeploy actions app-wide until it settles, preventing
  // concurrent start/stop of multiple assignments (see #277, #281)
  const preparing = deployedEnvironments.some((env) => !env.isReady)

  return {
    deployedUser,
    deployedGroup,
    preparing,
    submissions: submissionsQuery.data || [],
    isLoading: deployedEnvironmentsQuery.isLoading || submissionsQuery.isLoading,
    refetchAll: () => {
      void deployedEnvironmentsQuery.refetch()
    }
  }
}