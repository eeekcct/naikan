import {useLocalSearchParams} from 'expo-router';
import {WorkspaceDetail} from '../../../../brain/workspace';
export default function Detail(){const {id}=useLocalSearchParams<{id:string}>();return <WorkspaceDetail slot="home" id={typeof id==='string'?id:undefined}/>;}
