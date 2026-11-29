import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClassMastery,
  PracticeAnswerRequest,
  PracticeFeedback,
  PracticeView,
  QuestionType,
  StudentMastery,
} from '@novel/shared';
import { api, postJson } from '../services/api';
import { ASSIGNMENTS_KEY } from './useStudentAssignments';

// Học sinh: key bắt đầu bằng 'student' → tự xoá khi đăng xuất. Giáo viên: 'admin'.
const MASTERY_KEY = ['student', 'mastery'] as const;
const practiceKey = (id: string) => ['student', 'practice', id] as const;

export function useMyMastery(enabled = true) {
  return useQuery({
    queryKey: MASTERY_KEY,
    queryFn: () => api<StudentMastery>('/play/mastery'),
    enabled,
  });
}

export function useStartPractice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (type: QuestionType | null) =>
      postJson<PracticeView>('/play/practice', { type }),
    onSuccess: (view) => {
      qc.setQueryData(practiceKey(view.id), view);
      void qc.invalidateQueries({ queryKey: MASTERY_KEY });
    },
  });
}

export function usePractice(id: string) {
  return useQuery({
    queryKey: practiceKey(id),
    queryFn: () => api<PracticeView>(`/play/practice/${id}`),
    // Đang làm thì không tự tải lại (sẽ đè câu em đang trả lời).
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useAnswerPractice(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PracticeAnswerRequest) =>
      postJson<PracticeFeedback>(`/play/practice/${id}/answers`, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: MASTERY_KEY });
      // Bài tập "luyện dạng" tính từ lượt luyện.
      void qc.invalidateQueries({ queryKey: ASSIGNMENTS_KEY });
    },
  });
}

export function useClassMastery(classId: string) {
  return useQuery({
    queryKey: ['admin', 'mastery', classId],
    queryFn: () =>
      api<ClassMastery>(
        `/admin/mastery?classId=${encodeURIComponent(classId)}`,
      ),
    enabled: !!classId,
  });
}
