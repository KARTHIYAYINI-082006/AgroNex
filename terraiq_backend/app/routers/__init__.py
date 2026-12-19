from app.routers import (
                         auth,
                         billing,
                         bookings,
                         cron,
                         farmers,
                         finance,
                         fleet,
                         groups,
                         jobs,
                         maintenance,
                         masters,
                         notifications,
                         public,
                         reports,
                         requests,
                         tools,
                         users,
)

ROUTERS = [auth.router, users.router, masters.router, farmers.router, requests.router, bookings.router, groups.router,
           jobs.router, fleet.router, tools.router, maintenance.router, billing.router, finance.router, cron.router,
           reports.router, public.router, notifications.router]
