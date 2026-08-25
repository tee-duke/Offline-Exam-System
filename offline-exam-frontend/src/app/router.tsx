import { createBrowserRouter, Link } from 'react-router-dom';
import { CircleX, TriangleAlert } from 'lucide-react';
import { Layout } from '../components/Layout';
import { GuestOnly, RoleGuard, SessionBootstrap } from './guards';
import { Login } from '../pages/Login';
import { PasswordChange } from '../pages/PasswordChange';
import { StudentDashboard } from '../pages/Student';
import { ExamSetup, Quiz } from '../pages/Quiz';
import {
	Corrections,
	ResultHistory,
	ResultSummary,
} from '../pages/StudentResults';
import { AdminStudents } from '../pages/AdminStudents';
import { AdminQuestions } from '../pages/AdminQuestions';
import { AdminQuestionImport } from '../pages/AdminQuestionImport';
import { AdminResults } from '../pages/AdminResults';
import { AdminBackups } from '../pages/AdminBackups';
import { AdminSettings } from '../pages/AdminSettings';
import { AdminHealth } from '../pages/AdminHealth';
import {
	AdminExaminations,
	AdminSubjects,
	AdminTopics,
} from '../pages/AdminCatalogue';
import { Admin } from '../pages/Admin';
import { ThemeToggle } from '../theme/ThemeToggle';

function MessagePage({
	title,
	text,
	Icon,
}: {
	title: string;
	text: string;
	Icon: typeof CircleX;
}) {
	return (
		<main className="grid min-h-dvh place-items-center px-4 py-10">
			<ThemeToggle className="fixed right-4 top-4" />
			<div className="card w-full max-w-lg text-center">
				<Icon size={28} className="mx-auto text-primary-700" aria-hidden="true" />
				<h1 className="mt-3 text-2xl font-bold">{title}</h1>
				<p className="mt-2 text-slate-600">{text}</p>
				<Link className="btn btn-primary mt-5" to="/">
					Return home
				</Link>
			</div>
		</main>
	);
}

export const router = createBrowserRouter([
	{
		element: <SessionBootstrap />,
		children: [
			{
				element: <GuestOnly />,
				children: [
					{ path: '/', element: <Login /> },
					{ path: '/admin/login', element: <Login admin /> },
				],
			},
			{
				element: <RoleGuard role="ADMIN" />,
				children: [
					{ path: '/admin/change-password', element: <PasswordChange /> },
				],
			},
			{
				element: <Layout />,
				children: [
					{
						element: <RoleGuard role="STUDENT" />,
						children: [
							{ path: '/student', element: <StudentDashboard /> },
							{ path: '/student/exams/:id', element: <ExamSetup /> },
							{ path: '/student/quiz/:id', element: <Quiz /> },
							{ path: '/student/results', element: <ResultHistory /> },
							{ path: '/student/results/:id', element: <ResultSummary /> },
							{ path: '/student/results/:id/corrections', element: <Corrections /> },
						],
					},
					{
						element: <RoleGuard role="ADMIN" />,
						children: [
							{ path: '/admin', element: <Admin /> },
							{ path: '/admin/students', element: <AdminStudents /> },
							{ path: '/admin/examinations', element: <AdminExaminations /> },
							{ path: '/admin/subjects', element: <AdminSubjects /> },
							{ path: '/admin/topics', element: <AdminTopics /> },
							{ path: '/admin/questions', element: <AdminQuestions /> },
							{ path: '/admin/import', element: <AdminQuestionImport /> },
							{ path: '/admin/results', element: <AdminResults /> },
							{ path: '/admin/backups', element: <AdminBackups /> },
							{ path: '/admin/settings', element: <AdminSettings /> },
							{ path: '/admin/health', element: <AdminHealth /> },
						],
					},
				],
			},
		],
	},
	{
		path: '/unauthorized',
		element: (
			<MessagePage
				title="Access denied"
				text="Your account cannot open this page."
				Icon={CircleX}
			/>
		),
	},
	{
		path: '/server-unavailable',
		element: (
			<MessagePage
				title="Server unavailable"
				text="Check the local network connection and try again."
				Icon={TriangleAlert}
			/>
		),
	},
	{
		path: '*',
		element: (
			<MessagePage
				title="Page not found"
				text="The requested page does not exist."
				Icon={CircleX}
			/>
		),
	},
]);
