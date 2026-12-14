import projectsData from '@/data/projectsData'
import Card from '@/components/Card'
import { genPageMetadata } from 'app/seo'

const PROJECTS_SUBTITLE = 'Things built out of curiosity, craft, and the urge to tinker.'

export const metadata = genPageMetadata({
  title: 'Projects',
  description: PROJECTS_SUBTITLE,
})

export default function Projects() {
  return (
    <>
      <div>
        <div className="pb-6 pt-6">
          <h1 className="text-2xl font-extrabold leading-8 tracking-tight text-gray-900 dark:text-gray-100 sm:text-3xl sm:leading-9 lg:sr-only">
            Projects
          </h1>
          <p className="mt-3 max-w-2xl font-serif text-lg italic leading-relaxed text-logo/65 dark:text-logo-dark/60 sm:text-xl lg:mt-0">
            {PROJECTS_SUBTITLE}
          </p>
        </div>
        <div className="pb-12 pt-6">
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3 min-[2560px]:grid-cols-4">
            {projectsData.map((d) => (
              <Card
                key={d.title}
                title={d.title}
                description={d.description}
                imgSrc={d.imgSrc}
                href={d.href}
              />
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
