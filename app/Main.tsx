import HomeExperience from '@/components/home/HomeExperience'
import type { ClassicPostSummary, HomeTopographyData } from '@/lib/home/types'

export interface MainProps {
  readonly topography: HomeTopographyData
  readonly classicPosts: readonly ClassicPostSummary[]
}

export default function Main({ topography, classicPosts }: MainProps) {
  return <HomeExperience topography={topography} classicPosts={classicPosts} />
}
