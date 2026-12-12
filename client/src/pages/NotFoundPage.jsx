import { Link } from 'react-router-dom';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';

export function NotFoundPage() {
  return (
    <main className="min-h-screen bg-background text-on-surface flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <Card
          title="Page Not Found"
          subtitle="The page you requested does not exist."
        >
          <p className="mb-4 font-sans text-sm text-on-surface/75">
            Check the URL or return to the dashboard.
          </p>
          <Link to="/dashboard">
            <Button variant="primary" className="w-full">
              Go to Dashboard
            </Button>
          </Link>
        </Card>
      </div>
    </main>
  );
}
